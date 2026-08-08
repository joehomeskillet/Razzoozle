# Game Icons — Z-Image-Turbo Processing

## Source Files

Generated on **2026-08-08** using Z-Image-Turbo on local ComfyUI (Intel Arc Pro B50).

| Icon | Source PNG | Dimensions | Generated |
|------|-----------|------------|-----------|
| bow.png | `/nvmetank1/AI/comfyui/output/zimage_00079_.png` | 1024×1024 | Z-Image-Turbo (dreamshaper_8) |
| slingshot.png | `/nvmetank1/AI/comfyui/output/zimage_00080_.png` | 1024×1024 | Z-Image-Turbo (dreamshaper_8) |
| totem.png | `/nvmetank1/AI/comfyui/output/zimage_00081_.png` | 1024×1024 | Z-Image-Turbo (dreamshaper_8) |

## Processing Pipeline

All three icons were processed identically using Python 3 with PIL/Pillow:

### 1. White Background Keying
- **Brightness Calculation:** Average of RGB channels
- **Fully Transparent (Alpha = 0):** Brightness > 240
- **Soft Edge (Proportional Alpha):** Brightness 225–240 (linear alpha ramp based on distance from white threshold)
- **Preserved:** Brightness < 225

### 2. Content Bounding Box
- Identified non-transparent pixels (Alpha > 0) in keyed image
- Extracted minimal rectangle containing all content

### 3. Padding
- Applied 4% padding margin around content bounding box
- Based on maximum of width/height to maintain aspect ratio

### 4. Square Normalization
- Padded cropped image to perfect square
- Centered original content with transparent padding
- Ensures consistent aspect ratio for all icons

### 5. Final Resize
- Downsampled to 64×64 pixels
- Resampling filter: LANCZOS (high-quality)
- Preserved RGBA channel

## Output Verification

| Icon | Size | Mode | Transparent Pixels | Ratio |
|------|------|------|-------------------|----|
| bow.png | 64×64 | RGBA | 2784/4096 | 68.0% |
| slingshot.png | 64×64 | RGBA | 2458/4096 | 60.0% |
| totem.png | 64×64 | RGBA | 1856/4096 | 45.3% |

All icons pass validation (>10% transparency confirms successful background keying).

## Processing Script

- **Script:** `/process_icons.py` (Python 3.10+)
- **Dependencies:** Pillow (PIL)
- **Date Processed:** 2026-08-08
