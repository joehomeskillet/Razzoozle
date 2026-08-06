/**
 * Vite-resolved URLs for licensed Deep-Sea vendor PNG/SVG assets
 * (shark sprites and fish graphics — see
 * packages/web/src/assets/experiences/deep-sea/vendor/LICENSE-SOURCES.md).
 *
 * Paths are hashed by the bundler; never hard-code public absolute URLs.
 */

import sharkPose01Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-01.png?url"
import sharkPose02Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-02.png?url"
import sharkPose03Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-03.png?url"
import sharkPose04Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-04.png?url"
import sharkPose05Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-05.png?url"
import sharkPose06Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-06.png?url"
import sharkPose07Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-07.png?url"
import sharkPose08Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-08.png?url"
import sharkVariant01Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-variant-01.png?url"
import sharkVariant02Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-variant-02.png?url"
import sharkVariant03Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-variant-03.png?url"
import sharkVariant04Url from "../../../assets/experiences/deep-sea/vendor/shark/shark-variant-04.png?url"
import sharkPoseSheetUrl from "../../../assets/experiences/deep-sea/vendor/shark/shark-pose-sheet.png?url"
import sharkVariantSheetUrl from "../../../assets/experiences/deep-sea/vendor/shark/shark-variant-sheet.png?url"
import fish01Url from "../../../assets/experiences/deep-sea/vendor/fish/fish-01.svg?url"

/** Stable Pixi / diagnostics alias -> Vite-hashed asset URL. */
export const DEEP_SEA_SCENE_ASSET_URLS = {
  shark_pose_01: sharkPose01Url,
  shark_pose_02: sharkPose02Url,
  shark_pose_03: sharkPose03Url,
  shark_pose_04: sharkPose04Url,
  shark_pose_05: sharkPose05Url,
  shark_pose_06: sharkPose06Url,
  shark_pose_07: sharkPose07Url,
  shark_pose_08: sharkPose08Url,
  shark_variant_01: sharkVariant01Url,
  shark_variant_02: sharkVariant02Url,
  shark_variant_03: sharkVariant03Url,
  shark_variant_04: sharkVariant04Url,
  shark_pose_sheet: sharkPoseSheetUrl,
  shark_variant_sheet: sharkVariantSheetUrl,
  fish_01: fish01Url,
} as const

export type DeepSeaSceneAssetAlias = keyof typeof DEEP_SEA_SCENE_ASSET_URLS
