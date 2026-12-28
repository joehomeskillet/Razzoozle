//! Templates that ship inside the server. The config directory is a volume that no
//! update fills, so the server places them there itself at startup.

use super::{templates_dir, TEMPLATE_WRITES};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::PoisonError;
use std::{fs, io};

macro_rules! bundled {
    ($($id:literal),* $(,)?) => {
        &[$(($id, include_str!(concat!("../../../../../config/templates/", $id, ".json")))),*]
    };
}

/// Every file in config/templates of the repository.
pub(super) const TEMPLATES: &[(&str, &str)] = bundled![
    "tpl-boolean-mathematik",
    "tpl-deutsch-wortarten",
    "tpl-english-sentence",
    "tpl-geografie-pinpoint",
    "tpl-icebreaker",
    "tpl-math-quad",
    "tpl-sprachen-vocab",
    "tpl-unscored-mix",
];

/// Template ID and checksum of the version that was delivered last. An ID stays in it
/// after a deletion. Without the .json extension it is never listed as a template.
const MARKER: &str = ".delivered";

/// Checksums of all versions from before the marker, taken from the git history of
/// config/templates. A file with one of them was copied by hand and never edited.
/// Later versions are in the marker, so this list does not grow.
const UNMARKED_VERSIONS: &[&str] = &[
    // tpl-boolean-mathematik
    "04fafbe8835ff165cca9c6a7a601dd2a98b085f21dfb6fa8b1bc25eb71bf7ea1",
    "86289a211cbbbfad535ae7b7d7f8a3030121d352d2be917f755af840d0679a61",
    "ff9204d29b1079e785f2755c753ac594e35848b9c27a69b015ae4d17281ad68c",
    // tpl-deutsch-wortarten
    "3d5a16ceb3a4b363f20e1461db98ad94443a3c47984eec21d8a9bd80840f4b5d",
    "fb48369e16419bca4c11bf9a366a198db786480e8611cc10dd02a5bfe9b0737e",
    // tpl-english-sentence
    "5e8b179eed31f47b2937d09971fd4cdd606c1034d13a7f342387cb7155ffd3ec",
    // tpl-geografie-pinpoint
    "9864daf80b6012245e9b01363547387fb320482a3c679a72db5b293343384320",
    // tpl-icebreaker
    "cae95a44dbb68cb8c57419da78054c59d2c7a09b3378901a309055598b2cdf0e",
    // tpl-math-quad
    "5943dd7959a44b5b27f8a52f24c91dc92a7984f93fb1d6483e255f09597563fb",
    "7ff5e1777d9f759d22e97640d7781e61efd54c6d2121d3529c8201388312eeca",
    "f43ad4cb33bc61a1d6eb59eceae6fe8406c31066050782c15bb6ee333e41fc66",
    // tpl-sprachen-vocab
    "0495bf20407214acecf4602ebdce3bcdfe327e8e470d79fdff4ddbc329413836",
    "a57546cddb34d6589aaf510f1da9cfbf4a4c7739c1f7a2427a80bf93d0c2c773",
    // tpl-unscored-mix
    "2c85aedfe1210e6ab65d67ca08f6c4fc5a9666f120b7d928285912cce9895792",
    "c45971037002b591469fdcad1ecd927de13b557841dd5f3950eecd1ff503bb0b",
    "c58bf4839d0a34e2d15fd13d9cdcdd5087e53a83950064dbe743959c7e9445fe",
];

/// Called at startup. The server also runs without the bundled templates.
pub(crate) fn deliver_bundled_templates() {
    let dir = templates_dir();
    if let Err(error) = deliver(&dir, TEMPLATES) {
        tracing::warn!(dir = %dir.display(), %error, "Could not place the bundled templates");
    }
}

/// Add new templates and update unchanged ones. Edited and deleted ones stay as they are.
pub(super) fn deliver(dir: &Path, templates: &[(&str, &str)]) -> io::Result<()> {
    let _write = TEMPLATE_WRITES
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    fs::create_dir_all(dir)?;
    let marker_path = dir.join(MARKER);
    let known: BTreeMap<String, String> = match read_if_present(&marker_path)? {
        Some(raw) => serde_json::from_slice(&raw)?,
        None => BTreeMap::new(),
    };

    let mut marker = known.clone();
    for (id, content) in templates {
        match deliver_one(dir, id, content, known.get(*id)) {
            Ok(version) => {
                marker.insert((*id).to_owned(), version);
            }
            Err(error) => {
                tracing::warn!(template_id = id, %error, "Could not place a bundled template");
            }
        }
    }
    // Last: after a crash in between, the files already match and are only marked.
    if marker != known {
        replace_file(&marker_path, &serde_json::to_vec_pretty(&marker)?)?;
    }
    Ok(())
}

/// Returns the checksum for the marker.
fn deliver_one(dir: &Path, id: &str, content: &str, marked: Option<&String>) -> io::Result<String> {
    let path = dir.join(format!("{id}.json"));
    let bundled = checksum(content.as_bytes());
    let unchanged = match (read_if_present(&path)?, marked) {
        (None, None) => true,
        // Deleted in the manager.
        (None, Some(_)) => false,
        (Some(raw), marked) => {
            let found = checksum(&raw);
            if found == bundled {
                return Ok(bundled);
            }
            match marked {
                // Also an old version somebody put back on purpose differs from this one.
                Some(delivered) => found == *delivered,
                None => UNMARKED_VERSIONS.contains(&found.as_str()),
            }
        }
    };
    if unchanged {
        replace_file(&path, content.as_bytes())?;
        return Ok(bundled);
    }
    // An edited file without a mark gets one too, so that it stays away once deleted.
    Ok(marked.cloned().unwrap_or(bundled))
}

fn checksum(content: &[u8]) -> String {
    format!("{:x}", Sha256::digest(content))
}

fn read_if_present(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(raw) => Ok(Some(raw)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Atomic write: tmp + rename.
fn replace_file(path: &Path, content: &[u8]) -> io::Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    fs::write(&tmp, content)?;
    fs::rename(&tmp, path)
}
