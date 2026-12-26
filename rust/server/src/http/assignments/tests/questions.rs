use super::*;
use crate::http::solo::sequencing_wire_id;

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn attempt_and_login_only_send_playable_snapshot_fields_for_every_scored_type() {
    let f = Fixture::new().await;
    let c = &f.client;
    let mut questions = json!([
        {"type":"choice","answers":["A","B"],"solutions":[1]},
        {"type":"boolean","answers":["Yes","No"],"solutions":[1]},
        {"type":"multiple-select","answers":["A","B","C"],"solutions":[0,2]},
        {"type":"slider","min":0,"max":100,"correct":50},
        {"type":"type-answer","acceptedAnswers":["Bern"],"matchMode":"exact"},
        {"type":"sentence-builder","chunks":["A","B","C"]},
        {"type":"mathematik","correct":2,"tolerance":0.2,"decimals":1},
        {"type":"wortarten","tokens":["two","dogs"],"posSet":["number","noun"],"solutions":[0,1]},
        {"type":"fill-blank","segments":["","!"],"slots":[{"options":["A","B"],"correctIndex":1}]},
        {"type":"matching","leftItems":[{"label":"X","options":["A","B"],"correctIndex":1}]},
        {"type":"drop-pin","media":{"type":"image","url":"map"},"hotspotSpace":"image",
         "hotspots":[{"x":0.1,"y":0.3,"w":0.1,"h":0.2}]},
        {"type":"sequencing","items":[{"id":"first","label":"One"},{"id":"last","label":"Two"}],
         "correctOrder":["first","last"]}
    ]);
    let original = questions.as_array_mut().unwrap();
    for question in original.iter_mut() {
        question["question"] = json!("Snapshot");
        question["time"] = json!(20);
        question["cooldown"] = json!(5);
        question["submittedBy"] = json!("private");
    }
    sqlx::query("UPDATE quizzes SET questions = $1 WHERE id = $2")
        .bind(sqlx::types::Json(&*original))
        .bind(&f.quiz)
        .execute(&f.pool)
        .await
        .unwrap();
    assert_eq!(f.create().await["maxScore"], 12000);
    sqlx::query("UPDATE quizzes SET questions = '[]' WHERE id = $1")
        .bind(&f.quiz)
        .execute(&f.pool)
        .await
        .unwrap();

    let login = f.login().await;
    let attempt = c
        .send("attempt", login["token"].as_str().unwrap(), json!({}), 200)
        .await;
    let resumed = f.login().await;
    assert!(resumed["review"].is_null());
    let mut answer_ids = Vec::new();
    for open in [&attempt, &resumed["open"]] {
        let played = open["questions"].as_array().unwrap();
        assert_eq!(played.len(), original.len());
        for (index, question) in played.iter().enumerate() {
            assert_eq!(question["type"], original[index]["type"]);
            assert_eq!(question["question"], "Snapshot");
            for key in question.as_object().unwrap().keys() {
                assert!(
                    matches!(
                        key.as_str(),
                        "question"
                            | "type"
                            | "time"
                            | "cooldown"
                            | "answers"
                            | "min"
                            | "max"
                            | "shuffledChunks"
                            | "decimals"
                            | "tokens"
                            | "posSet"
                            | "segments"
                            | "slots"
                            | "leftItems"
                            | "media"
                            | "hotspotSpace"
                            | "shuffledItems"
                    ),
                    "{index} {key}"
                );
            }
        }
        assert_eq!(played[5]["shuffledChunks"].as_array().unwrap().len(), 3);
        assert_eq!(
            played[8]["slots"],
            json!([{"options":["A","B"],"correctIndex":0}])
        );
        assert_eq!(
            played[9]["leftItems"],
            json!([{"label":"X","options":["A","B"],"correctIndex":0}])
        );
        let items = played[11]["shuffledItems"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        answer_ids.clear();
        for (id, label) in [("first", "One"), ("last", "Two")] {
            let item = items.iter().find(|item| item["label"] == label).unwrap();
            assert_eq!(
                item,
                &json!({"id":sequencing_wire_id(&c.id, 11, id),"label":label})
            );
            answer_ids.push(item["id"].clone());
        }
    }
    let answer = json!({"attemptId":attempt["attemptId"],"questionIndex":11,
        "answerText":serde_json::to_string(&answer_ids).unwrap()});
    let verdict = c
        .send("answer", resumed["token"].as_str().unwrap(), answer, 200)
        .await;
    assert_eq!(
        verdict,
        json!({"questionIndex":11,"correct":true,"points":1000,"stored":false})
    );
    f.cleanup().await;
}
