import type { PowerupType } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import acidRain from "@razzoozle/web/assets/rz/power/rz-power-acid_rain.svg"
import fertilizer from "@razzoozle/web/assets/rz/power/rz-power-fertilizer.svg"
import locustSwarm from "@razzoozle/web/assets/rz/power/rz-power-locust_swarm.svg"
import sunbeam from "@razzoozle/web/assets/rz/power/rz-power-sunbeam.svg"
import umbrellaShield from "@razzoozle/web/assets/rz/power/rz-power-umbrella_shield.svg"

export const powerArt = {
  acid_rain: acidRain,
  fertilizer,
  locust_swarm: locustSwarm,
  sunbeam,
  umbrella_shield: umbrellaShield,
} satisfies Record<PowerupType, string>
