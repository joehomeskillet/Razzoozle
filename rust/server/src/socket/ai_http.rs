//! AI provider HTTP client: direct API calls to OpenAI-compatible or Anthropic backends.

use serde_json::{json, Value};

const REQUEST_TIMEOUT_MS: u64 = 60_000;

/// No redirects: a 3xx must not carry the provider key to another URL.
/// The timeout covers the whole request, from connecting to the end of the body.
fn ai_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_millis(REQUEST_TIMEOUT_MS))
        .build()
        .map_err(|_| "errors:ai.providerError".to_string())
}

/// Call OpenAI-compatible endpoint: POST {baseUrl}/chat/completions.
pub async fn call_openai_compatible(
    base_url: &str,
    model: &str,
    key: Option<&str>,
    messages: Vec<(String, String)>,
    json: bool,
    temperature: f64,
) -> Result<String, String> {
    let url = format!("{}/chat/completions", base_url);

    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        "content-type",
        reqwest::header::HeaderValue::from_static("application/json"),
    );

    if let Some(k) = key {
        headers.insert(
            "Authorization",
            reqwest::header::HeaderValue::from_str(&format!("Bearer {}", k))
                .map_err(|_| "errors:ai.providerError".to_string())?,
        );
    }

    // OpenRouter attribution headers (harmless on other providers).
    headers.insert(
        "HTTP-Referer",
        reqwest::header::HeaderValue::from_static("https://rahoot.local"),
    );
    headers.insert(
        "X-Title",
        reqwest::header::HeaderValue::from_static("Rahoot"),
    );

    let msg_objs: Vec<Value> = messages
        .into_iter()
        .map(|(role, content)| json!({"role": role, "content": content}))
        .collect();

    let mut body = json!({
        "model": model,
        "messages": msg_objs,
        "temperature": temperature,
    });

    if json {
        body["response_format"] = json!({"type": "json_object"});
    }

    let client = ai_http_client()?;
    let response = client
        .post(&url)
        .headers(headers)
        .json(&body)
        .send()
        .await
        .map_err(|_| "errors:ai.providerError".to_string())?;

    if !response.status().is_success() {
        return Err("errors:ai.providerError".to_string());
    }

    let data: Value = response
        .json()
        .await
        .map_err(|_| "errors:ai.providerError".to_string())?;

    let content = data
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str());

    content
        .ok_or("errors:ai.providerError".to_string())
        .map(|s| s.to_string())
}

/// Call Anthropic endpoint: POST https://api.anthropic.com/v1/messages.
pub async fn call_anthropic(
    model: &str,
    key: &str,
    system: Option<&str>,
    prompt: &str,
    json: bool,
    max_tokens: Option<u32>,
    temperature: f64,
) -> Result<String, String> {
    let url = "https://api.anthropic.com/v1/messages";

    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        "x-api-key",
        reqwest::header::HeaderValue::from_str(key)
            .map_err(|_| "errors:ai.providerError".to_string())?,
    );
    headers.insert(
        "anthropic-version",
        reqwest::header::HeaderValue::from_static("2023-06-01"),
    );
    headers.insert(
        "content-type",
        reqwest::header::HeaderValue::from_static("application/json"),
    );

    let final_prompt = if json {
        format!("{}\n\nRespond ONLY with valid JSON.", prompt)
    } else {
        prompt.to_string()
    };

    let mut body = json!({
        "model": model,
        "max_tokens": max_tokens.unwrap_or(1024),
        "temperature": temperature,
        "messages": [{"role": "user", "content": final_prompt}],
    });

    if let Some(sys) = system {
        body["system"] = Value::String(sys.to_string());
    }

    let client = ai_http_client()?;
    let response = client
        .post(url)
        .headers(headers)
        .json(&body)
        .send()
        .await
        .map_err(|_| "errors:ai.providerError".to_string())?;

    if !response.status().is_success() {
        return Err("errors:ai.providerError".to_string());
    }

    let data: Value = response
        .json()
        .await
        .map_err(|_| "errors:ai.providerError".to_string())?;

    let text = data
        .get("content")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("text"))
        .and_then(|t| t.as_str());

    text.ok_or("errors:ai.providerError".to_string())
        .map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::call_openai_compatible;
    use std::net::SocketAddr;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    fn header_is(line: &str, name: &str, value: &str) -> bool {
        let Some((got_name, got_value)) = line.split_once(':') else {
            return false;
        };
        got_name.trim().eq_ignore_ascii_case(name) && got_value.trim() == value
    }

    /// A same-origin redirect must not receive the provider key.
    #[tokio::test]
    async fn p1_redirect_does_not_forward_key() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let saw_first = Arc::new(AtomicBool::new(false));
        let sent_307 = Arc::new(AtomicBool::new(false));
        let saw_collect = Arc::new(AtomicBool::new(false));
        let leaked = Arc::new(Mutex::new(None::<String>));
        let saw_first_task = saw_first.clone();
        let sent_307_task = sent_307.clone();
        let saw_collect_task = saw_collect.clone();
        let leaked_task = leaked.clone();
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<()>();
        let ready_task = Arc::new(Mutex::new(Some(ready_tx)));
        let server = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let mut buf = Vec::new();
                let mut tmp = [0u8; 2048];
                while let Ok(n) = socket.read(&mut tmp).await {
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                    if buf.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
                        break;
                    }
                }
                let req = String::from_utf8_lossy(&buf);
                let request_line = req.lines().next().unwrap_or("");
                if request_line.contains(" /collect ") {
                    saw_collect_task.store(true, Ordering::SeqCst);
                    for line in req.lines() {
                        if let Some((_, value)) = line.split_once(':') {
                            if line.to_ascii_lowercase().starts_with("authorization:") {
                                *leaked_task.lock().unwrap() = Some(value.trim().to_string());
                            }
                        }
                    }
                    let body = b"{}";
                    let head = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    socket.write_all(head.as_bytes()).await.ok();
                    socket.write_all(body).await.ok();
                    continue;
                }
                let chat = request_line.starts_with("POST ")
                    && request_line.contains(" /chat/completions ");
                let canary = req
                    .lines()
                    .any(|line| header_is(line, "authorization", "Bearer p1-redirect-canary"));
                if chat && canary {
                    saw_first_task.store(true, Ordering::SeqCst);
                    let head = b"HTTP/1.1 307 Temporary Redirect\r\nLocation: /collect\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    if socket.write_all(head).await.is_ok() {
                        sent_307_task.store(true, Ordering::SeqCst);
                    }
                } else if !request_line.contains(" /collect ") {
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        )
                        .await;
                }
                if let Some(tx) = ready_task.lock().unwrap().take() {
                    let _ = tx.send(());
                }
            }
        });

        let result = call_openai_compatible(
            &format!("http://{addr}"),
            "m",
            Some("p1-redirect-canary"),
            vec![("user".into(), "ping".into())],
            false,
            0.0,
        )
        .await;
        let _ = tokio::time::timeout(std::time::Duration::from_secs(2), ready_rx).await;
        server.abort();

        assert!(
            saw_first.load(Ordering::SeqCst),
            "first request with the canary Authorization header never reached the test server"
        );
        assert!(
            sent_307.load(Ordering::SeqCst),
            "test server did not answer the first request with 307"
        );
        assert!(
            !saw_collect.load(Ordering::SeqCst),
            "client followed the redirect: {:?}",
            leaked.lock().unwrap()
        );
        assert!(leaked.lock().unwrap().is_none());
        assert!(result.is_err(), "redirect target must not count as success");
    }

    /// Reads one request up to the end of its headers.
    async fn read_request_head(socket: &mut TcpStream) {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 2048];
        while !buf.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
            let n = socket.read(&mut tmp).await.unwrap();
            assert!(n > 0, "client closed before the request was complete");
            buf.extend_from_slice(&tmp[..n]);
        }
    }

    async fn call_test_server(addr: SocketAddr) -> Result<String, String> {
        call_openai_compatible(
            &format!("http://{addr}"),
            "m",
            None,
            vec![("user".into(), "ping".into())],
            false,
            0.0,
        )
        .await
    }

    #[tokio::test]
    async fn complete_json_response_is_returned() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            read_request_head(&mut socket).await;
            let body = r#"{"choices":[{"message":{"content":"pong"}}]}"#;
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(response.as_bytes()).await.unwrap();
            // Drain until the client is done, so closing never resets the response.
            while matches!(socket.read(&mut [0u8; 2048]).await, Ok(n) if n > 0) {}
        });

        assert_eq!(call_test_server(addr).await, Ok("pong".to_string()));
        server.abort();
    }

    /// Slow headers and a body that never ends share one 60 s budget.
    #[tokio::test]
    async fn open_response_body_ends_with_provider_error() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            read_request_head(&mut socket).await;
            // From here on only timers are pending: run them on the virtual clock.
            tokio::time::pause();
            tokio::time::sleep(Duration::from_secs(40)).await;
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{")
                .await
                .unwrap();
            // Returns once the client has closed the connection.
            while matches!(socket.read(&mut [0u8; 2048]).await, Ok(n) if n > 0) {}
        });

        let started = tokio::time::Instant::now();
        let result = tokio::time::timeout(Duration::from_secs(300), call_test_server(addr))
            .await
            .expect("request outlived its budget while the response body stayed open");
        let elapsed = started.elapsed();

        assert_eq!(result, Err("errors:ai.providerError".to_string()));
        assert!(
            (55..65).contains(&elapsed.as_secs()),
            "headers and body must share the 60 s budget, took {elapsed:?}"
        );
        tokio::time::timeout(Duration::from_secs(5), server)
            .await
            .expect("client kept the connection open after the timeout")
            .unwrap();
    }
}
