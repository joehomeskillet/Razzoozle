use super::{NO_PLAYERS_CONNECTED_ERROR, NO_SCORED_QUESTIONS_ERROR};
use crate::state::{GameRegistry, TEAMS};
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
        let join = load(lang, "join");
        let require = |resource: &Value, key: &str| {
            let text = key
                .split('.')
                .fold(resource, |node, part| &node[part])
                .as_str()
                .unwrap_or_default()
                .trim();
            assert!(!text.is_empty() && text != key, "{lang}: {key}");
        };

        // Flower Battle shares the same team names as every other mode.
        assert!(
            game["flowerBattle"].get("teams").is_none(),
            "{lang}: duplicate team names"
        );
        for team in TEAMS {
            require(&game, &format!("teams.{team}"));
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
        for error in [
            GameRegistry::validate_username("A").unwrap_err(),
            GameRegistry::validate_username(&"A".repeat(21)).unwrap_err(),
            "errors:auth.invalidInviteCode",
            "errors:game.notFound",
            "errors:game.invalidCredentials",
        ] {
            let key = error.strip_prefix("errors:").unwrap();
            require(&join, key);
            assert!(key
                .split('.')
                .fold(&errors, |node, part| &node[part])
                .is_null());
        }
    }
}
