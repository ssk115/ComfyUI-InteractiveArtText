# ComfyUI-InteractiveArtText

[![License: CC BY-ND 4.0](https://img.shields.io/badge/License-CC%20BY--ND%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nd/4.0/)

**Interactive Art Text Overlay**는 ComfyUI에서 이미지 및 다중 프레임 영상 배치(`IMAGE` Batch) 위에 고해상도 안티앨리어싱 아트 텍스트를 직관적으로 배치하고 합성할 수 있는 커스텀 노드입니다.

---

## 주요 기능

- **실시간 인터랙티브 미리보기 캔버스**
  - 연결된 입력 이미지를 노드 하단 캔버스에 실시간으로 렌더링합니다.
  - **텍스트 영역 드래그** → `pos_x`, `pos_y` 좌표 실시간 갱신
  - **모서리 4개 핸들 드래그** → `scale` 배율 실시간 갱신
  - **상단 회전 핸들 드래그** → `rotation` 각도(`-180° ~ 180°`) 실시간 갱신
- **커스텀 컬러 피커 팝업**
  - `primary_color`, `secondary_color`, `stroke_color` 클릭 시 2D 무지개 스펙트럼 + 명도 슬라이더 + 색상 비교 바가 포함된 컬러 피커가 즉시 열립니다.
- **실시간 폰트 스캔 및 미리보기 연동**
  - `C:\Windows\Fonts`, `%LOCALAPPDATA%\Microsoft\Windows\Fonts`, 노드 내부 `fonts/` 폴더의 `.ttf`/`.otf` 폰트를 자동 스캔합니다.
  - `Custom Font Path`로 외부 폰트 파일 또는 폴더 경로 지정 시 미리보기 캔버스와 최종 결과물에 동일한 폰트가 적용됩니다.
- **50가지 아트 텍스트 스타일 프리셋**
  - 모든 프리셋에서 사용자 지정 `primary_color` / `secondary_color`를 지원합니다.
- **이미지 & 영상 배치 + 알파 마스크 동시 출력**
  - 단일 이미지 및 다중 프레임 영상 배치를 한 번에 합성하며, `(IMAGE, MASK)`를 함께 출력합니다.

---

## 설치 방법

ComfyUI의 `custom_nodes` 폴더로 이동해 저장소를 클론합니다.

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/ssk115/ComfyUI-InteractiveArtText.git
```

필수 패키지(`Pillow`, `numpy`, `torch`)가 없는 경우 아래 명령으로 설치합니다.

```bash
pip install -r ComfyUI-InteractiveArtText/requirements.txt
```

설치 후 **ComfyUI를 재시작**하면 노드 메뉴의 `image/text` 카테고리에서 **Interactive Art Text Overlay**를 찾을 수 있습니다.

---

## 사용 방법

1. **`image` 입력 연결:** `Load Image`, `KSampler` 출력, 또는 영상 프레임 배치를 `image` 포트에 연결합니다.
2. **텍스트 및 폰트 설정:**
   - `text`에 표시할 문구(한글·영문·줄바꿈 지원)를 입력합니다.
   - `font_source`를 `System & Custom Fonts`로 두고 `font_name`에서 폰트를 고릅니다. (`custom_font_path`는 외부 경로의 폰트를 직접 쓸 때만 입력하며, 평소에는 비워 두셔도 됩니다.)
3. **스타일 및 색상 선택:**
   - `art_style`에서 50가지 스타일 중 하나를 선택합니다.
   - `primary_color`, `secondary_color`, `stroke_color` 위젯을 클릭해 색상표에서 원하는 색상을 선택합니다.
4. **미리보기 캔버스에서 직접 배치:**
   - 노드 하단 캔버스에서 텍스트를 드래그해 위치를 맞추고, 모서리 핸들로 크기(`scale`), 상단 노란 원 핸들로 회전(`rotation`)을 조절합니다.
5. **실행 (`Queue`):** `image` 출력은 합성된 이미지/영상을, `mask` 출력은 텍스트 알파 마스크를 반환합니다.

---

## 입력 / 출력 사양

| 구분 | 이름 | 타입 | 설명 |
| :--- | :--- | :--- | :--- |
| **Input** | `image` | `IMAGE` | 단일 이미지 또는 다중 프레임 영상 배치 |
| **Input** | `text` | `STRING` | 표시할 텍스트 (멀티라인 지원) |
| **Input** | `font_source` | `COMBO` | `System & Custom Fonts` / `Custom Font Path` |
| **Input** | `font_name` | `COMBO` | 자동 스캔된 `.ttf`/`.otf` 폰트 목록 |
| **Input** | `custom_font_path` | `STRING` | 선택 입력용 외부 폰트 파일/폴더 경로 |
| **Input** | `font_size` | `INT` | 기본 글자 크기 (`10 ~ 1000`) |
| **Input** | `art_style` | `COMBO` | 50가지 아트 텍스트 스타일 프리셋 |
| **Input** | `primary_color` | `STRING` | 메인 글자 색상 (HEX, 클릭 시 색상표) |
| **Input** | `secondary_color` | `STRING` | 보조·발광·그라데이션 색상 (HEX, 클릭 시 색상표) |
| **Input** | `stroke_width` | `INT` | 외곽선 두께 (`0 ~ 50`) |
| **Input** | `stroke_color` | `STRING` | 외곽선 색상 (HEX, 클릭 시 색상표) |
| **Input** | `shadow_offset` | `INT` | 그림자 및 3D 입체 깊이 (`0 ~ 100`) |
| **Input** | `opacity` | `FLOAT` | 전체 불투명도 (`0.0 ~ 1.0`) |
| **Input** | `pos_x`, `pos_y` | `FLOAT` | 정규화 중심 좌표 (`0.0 ~ 1.0`) |
| **Input** | `scale` | `FLOAT` | 배율 (`0.1 ~ 10.0`) |
| **Input** | `rotation` | `FLOAT` | 회전 각도 (`-180.0° ~ 180.0°`) |
| **Output** | `image` | `IMAGE` | 텍스트가 합성된 이미지/영상 배치 |
| **Output** | `mask` | `MASK` | 텍스트 영역 알파 마스크 |

---

## 50가지 아트 스타일 목록

- **기본 · 입체 · 효과:** `Clean Solid`, `Neon Glow`, `Gold Metallic`, `Chrome Silver`, `3D Extrude Shadow`, `Cinema Subtitle Box`, `Cyberpunk Gradient`, `Pop Art Comic`, `Rose Gold Metallic`, `Sunset Vaporwave`, `Fire & Magma`, `Ice & Frost`, `Emerald Hologram`, `Retro 80s Synth`, `Double Outline`, `Glassmorphism Box`, `Long Drop Shadow`, `Glitch RGB Split`, `Sticker Cutout`, `Pastel Gradient`
- **메탈릭 · 주얼:** `Platinum Metallic`, `Bronze Copper`, `Titanium Dark`, `Royal Amethyst`, `Ruby Crimson`
- **네온 · 발광:** `Neon Pink`, `Neon Lime`, `Electric Blue`, `Ultraviolet Pulse`, `Laser Red`, `Toxic Acid`
- **자연 · 스펙트럼:** `Ocean Wave`, `Aurora Borealis`, `Cherry Blossom`, `Galaxy Nebula`, `Forest Moss`, `Desert Sand`, `Rainbow Prism`, `Midnight Indigo`
- **자막 · 박스 배지:** `Netflix Red Box`, `YouTube Highlight`, `News Ticker Bar`, `Minimal White Pill`, `Neon Frame Box`
- **특수 타이포그래피:** `Vintage Sepia`, `Matrix Digital`, `Manga Impact`, `Soft Cloud`, `Dark Grunge`, `Holographic Foil`

---

## 라이선스 (License)

이 프로젝트는 **Creative Commons Attribution-NoDerivatives 4.0 International (CC BY-ND 4.0)** 라이선스를 따릅니다.  
- **저작자 표시(BY):** 원작자(`ssk115`) 및 출처를 명시해야 합니다.
- **변경 금지(ND):** 본 노드를 수정·변형하거나 이를 기반으로 한 2차 저작물을 배포할 수 없습니다.

자세한 내용은 [LICENSE](./LICENSE) 파일 또는 [CC BY-ND 4.0 공식 페이지](https://creativecommons.org/licenses/by-nd/4.0/)를 참고하세요.
