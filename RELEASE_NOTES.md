<img width="1672" height="941" alt="독도와 닮은 맥OS 독 앱 소개" src="https://github.com/user-attachments/assets/7050e0cb-7d69-4797-94d1-75c3b4c1ae4d" />

## 🇰🇷 독도 (Dock-do) v1.2.0

독립 실행형 크로스플랫폼(macOS / Windows) 세컨드 Dock **v1.2.0** 릴리즈입니다.

### ✨ 신규 기능
- **실행 중인 앱 표시**: 실행 중인 앱 아이콘 오른쪽 아래에 작은 초록색 플레이 배지를 표시합니다.
- **자동 숨기기 및 4종 모션**: 고정 위치 모드에서 자동 숨기기를 지원하며, **이징 / 미키 마우징 / 스프링 / 팝** 모션과 켜기·끄기, **나오는 시간 / 들어가는 시간**(`0.1s ~ 3.0s`, 기본값 `1.0s`) 설정을 추가했습니다.
- **다른 앱 창과 겹침 방지 (영역 예약)**: Windows는 AppBar(`SHAppBarMessage`)로 작업표시줄처럼 화면 영역을 예약하고, macOS는 손쉬운 사용(`AXUIElement`) 권한으로 겹치는 창을 독 밖으로 이징 애니메이션과 함께 밀어냅니다. (밀어내기 간격 `0~40px`, 기본값 `8px`)
- **설정창 밝게/어둡게 테마 지원**: 라이트·다크 모드 전환 시 macOS 네이티브 타이틀바까지 함께 연동됩니다.
- **설정창 한글/영문 언어 전환**: 헤더 아이콘 버튼으로 즉시 언어를 전환할 수 있습니다.
- **디스플레이 비율 기반 위치 선택기**: 선택 모니터 비율(`16:9` / `16:10`)의 미리보기 화면에서 상/하/좌/우 및 중앙(자유 이동) 위치를 직접 선택할 수 있으며, 정렬 변경 시 선택 버튼이 부드러운 GPU `translate3d` 이징으로 이동합니다.

### 🛠 개선 사항
- **멀티 모니터 → 싱글 모니터 전환 수정**: 전체 화면 대신 작업 영역(`work_area`) 기준으로 배치하고 모니터 변경을 감지해 자동 재배치하여, macOS 기본 Dock 및 Windows 작업표시줄과 겹치는 현상을 해결했습니다.
- **투명 툴팁 여백 클릭 통과**: 독 바깥쪽 투명 툴팁 여백 영역은 클릭이 통과되도록 처리해, 항상 위/겹침 방지 상태에서도 뒤 창의 드래그바와 툴바 버튼을 정상적으로 클릭할 수 있습니다.
- **항상 위 · 자동 숨기기 상호 배타 처리**: 자동 숨기기를 켜면 항상 위가 꺼지고, 항상 위를 켜면 자동 숨기기가 꺼집니다.
- **설정창 열림 시 충돌 방지**: 설정창이 열려 있는 동안에는 독의 항상 위 및 자동 숨기기를 일시 해제해 설정창 이동과 위치 조정이 편리해졌습니다.
- **설정창 레이아웃 개편**: 창 크기를 `1180×820`으로 확장하고 **독 배치∙아이콘 설정 / 시스템** 탭을 3열, **외관** 탭을 2열(하단 높이 정렬)로 개편했으며, 헤더 오른쪽을 아이콘형 버튼으로 정리했습니다.
- **가장자리 최소 여백 축소**: 기본 창 여백을 `16px` → `4px`로 줄여 화면 가장자리에 더 밀착되도록 개선했습니다.
- **라이트 모드 가독성 개선**: 손쉬운 사용 권한 안내 텍스트의 명암 대비를 높였습니다.

### 📦 설치 파일 안내
- `Dock-do-1.2.0-macOS-ARM.dmg` : macOS Apple Silicon (M1 / M2 / M3 / M4 등)
- `Dock-do-1.2.0-macOS-intel.dmg` : macOS Intel
- `Dock-do-1.2.0-WIndows.exe` : Windows (64-bit)

---

## 🇺🇸 Dock-do v1.2.0

Independent cross-platform (macOS / Windows) secondary Dock **v1.2.0** release.

### ✨ New Features
- **Running App Indicator**: Displays a small green play badge at the bottom-right corner of running app icons.
- **Auto-Hide & 4 Motion Presets**: Added docked-mode auto-hide with toggleable **Easing / Mickey-Mousing / Spring / Pop** animations and configurable **Show / Hide durations** (`0.1s – 3.0s`, default `1.0s`).
- **Prevent Window Overlap (Screen Area Reservation)**: Reserves screen space via Win32 AppBar (`SHAppBarMessage`) on Windows, and smoothly nudges overlapping windows out using macOS Accessibility API (`AXUIElement`) with ease-out easing and configurable push gap (`0–40px`, default `8px`).
- **Settings Light / Dark Theme**: Instant Light and Dark theme switching synced with native macOS window appearance.
- **Settings Language Toggle (KO / EN)**: Switch between Korean and English directly from the settings header.
- **Interactive Display Position Selector**: Pick Top / Bottom / Left / Right / Floating (Center) inside a `16:9` or `16:10` monitor preview matching your selected display. The active position button smoothly glides with GPU-accelerated `translate3d` ease-in-out motion when changing alignment.

### 🛠 Improvements
- **Dual-to-Single Monitor Dock Overlap Fix**: Docked positioning now uses monitor `work_area` and listens for monitor/work-area changes so Dock-do stays cleanly above the macOS Dock and Windows taskbar when disconnecting an external monitor.
- **Transparent Margin Click-Through**: Mouse clicks now pass through invisible tooltip padding outside the visible dock container, keeping underlying window drag bars and toolbars fully clickable.
- **Mutually Exclusive Always on Top & Auto-Hide**: Enabling Auto-Hide automatically turns off Always on Top, and vice versa.
- **Temporary Pause While Settings is Open**: Always on Top and Auto-Hide pause automatically while the Settings window is open so configuring and dragging are effortless.
- **Redesigned Settings Window**: Expanded to `1180×820` with balanced 3-column (`Dock Layout & Icons`, `System`) and 2-column (`Appearance`) layouts, equalized section heights, moved window behavior into `Dock Layout & Icons`, and refined header controls into compact icon buttons.
- **Tighter Screen Edge Margin**: Reduced invisible outer padding from `16px` to `4px` so the dock can sit flush against screen edges.
- **Light Mode Contrast Polish**: Improved readability of Accessibility permission status text in Light mode.

### 📦 Downloads
- `Dock-do-1.2.0-macOS-ARM.dmg` : macOS Apple Silicon (M1 / M2 / M3 / M4, etc.)
- `Dock-do-1.2.0-macOS-intel.dmg` : macOS Intel
- `Dock-do-1.2.0-WIndows.exe` : Windows (64-bit)
