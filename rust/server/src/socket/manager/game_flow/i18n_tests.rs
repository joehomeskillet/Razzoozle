use super::{NO_PLAYERS_CONNECTED_ERROR, NO_SCORED_QUESTIONS_ERROR};
use crate::state::TEAMS;
use razzoozle_engine::flower_battle::powerups::{
    OPTION_ACID_RAIN, OPTION_FERTILIZER, OPTION_LOCUST_SWARM, OPTION_SUNBEAM,
    OPTION_UMBRELLA_SHIELD,
};
use razzoozle_protocol::player::ItemTypeId;
use serde_json::Value;

#[test]
fn localized_game_keys_cover_server_values() {
    let locales =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/web/src/locales");
    let load = |lang: &str, ns| {
        let path = locales.join(lang).join(format!("{ns}.json"));
        let data = std::fs::read_to_string(&path).unwrap_or_else(|err| {
            panic!("{}: {err}", path.display());
        });
        serde_json::from_str::<Value>(&data).unwrap()
    };

    for lang in ["de", "en", "es", "fr", "it", "zh"] {
        let game = load(lang, "game");
        let errors = load(lang, "errors");
        let require = |resource: &Value, key: &str| {
            let text = key
                .split('.')
                .fold(resource, |node, part| &node[part])
                .as_str()
                .unwrap_or_default()
                .trim();
            assert!(!text.is_empty() && text != key, "{lang}: {key}");
        };

        for team in TEAMS {
            require(&game, &format!("teams.{team}"));
            require(&game, &format!("flowerBattle.teams.{team}"));
        }
        for item in [ItemTypeId::Skip, ItemTypeId::PushDown] {
            let item = serde_json::to_value(item).unwrap();
            let id = item.as_str().unwrap();
            require(&game, &format!("pyramid.item.{id}.label"));
        }
        for option in [
            OPTION_FERTILIZER,
            OPTION_SUNBEAM,
            OPTION_UMBRELLA_SHIELD,
            OPTION_ACID_RAIN,
            OPTION_LOCUST_SWARM,
        ] {
            let key = format!("flowerBattle.powerupVote.options.{option}");
            require(&game, &format!("{key}.name"));
            require(&game, &format!("{key}.effect"));
        }
        for error in [NO_PLAYERS_CONNECTED_ERROR, NO_SCORED_QUESTIONS_ERROR] {
            require(&errors, error.strip_prefix("errors:").unwrap());
        }
    }
}
