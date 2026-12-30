<img width="1672" height="941" alt="독도와 닮은 맥OS 독 앱 소개" src="https://github.com/user-attachments/assets/cb85478f-92ee-439c-807f-f5f327cd2831" />

# 독도 (Dock-do)

대한민국의 독도처럼 시스템 기본 Dock에서 떨어져 독립적으로 동작하는 **크로스플랫폼(macOS / Windows) 세컨드 Dock**입니다.  
외장 드라이브나 사용자 지정 폴더 등 비표준 경로에 설치된 앱을 간편하게 등록하고 빠르게 실행할 수 있습니다.

---

## 🇰🇷 한국어

### 주요 기능

- **독립 실행**: 시스템 기본 Dock / 작업 표시줄과 별개로 동작하며, 트레이 아이콘으로 표시·숨김·설정·종료를 제어할 수 있습니다.
- **다양한 위치 및 창 모드**: 화면 상/하/좌/우 고정형, 자유 이동형(가로/세로), 자유 창 크기 조절(Fit 버튼으로 아이콘 수에 맞춰 자동 크기 맞춤)을 지원합니다.
- **자동 숨기기 및 4종 모션**: 고정 위치 모드에서 자동 숨기기를 지원하며, **이징 / 미키 마우징 / 스프링 / 팝** 모션과 나오는·들어가는 시간(`0.1s ~ 3.0s`)을 세부 설정할 수 있습니다. (`항상 위`와 상호 배타)
- **다른 앱 창과 겹침 방지 (영역 예약)**: Windows는 작업표시줄처럼 AppBar로 화면 영역을 예약하고, macOS는 손쉬운 사용(`AXUIElement`) 권한으로 겹치는 창을 독 밖으로 부드러운 이징 애니메이션과 함께 밀어냅니다. (밀어내기 간격 `0~40px` 조절 가능)
- **실행 중인 앱 표시**: 실행 중인 앱 아이콘 오른쪽 아래에 작은 초록색 플레이 배지를 표시합니다.
- **멀티 모니터 지원**: 2개 이상의 디스플레이 연결 시 대상 모니터 지정 및 위치 기억, 모니터 해제 시 작업 영역(`work_area`) 기준으로 기본 Dock / 작업표시줄 위에 자동 재배치됩니다.
- **간편한 앱 등록 및 인터랙션**: 드래그앤드롭 또는 `+` 버튼 추가, 아이콘 Hover 툴팁 및 강조 테두리, 우클릭 메뉴(실행·폴더 열기·커스텀 아이콘 변경·제거)를 제공합니다.
- **투명 여백 자동 클릭 통과**: 독 바깥쪽 투명 툴팁 여백은 마우스 클릭이 뒤 창으로 통과되어 창 드래그바 및 툴바 조작을 방해하지 않습니다.
- **설정창 UX**: 3열/2열 반응형 레이아웃, 실제 모니터 비율(`16:9` / `16:10`) 기반 위치 선택기(정렬 변경 시 GPU `translate3d` 이징 이동), **라이트/다크 테마** 및 **한글/영문** 즉시 전환, 아이콘형 헤더 버튼을 지원합니다.
- **시스템 통합 및 자동 업데이트 알림**: macOS / Windows 시작 시 자동 실행, GitHub 최신 릴리즈 자동 확인 및 업데이트 안내 모달을 제공합니다.

### 다운로드 및 설치

최신 설치 파일은 [GitHub Releases](https://github.com/creatorjosephkr/dock-do/releases/latest) 페이지에서 다운로드할 수 있습니다.

- **macOS (Apple Silicon - M1 / M2 / M3 / M4 등)**: `Dock-do-*-macOS-ARM.dmg`
- **macOS (Intel)**: `Dock-do-*-macOS-intel.dmg`
- **Windows (64-bit)**: `Dock-do-*-WIndows.exe`

#### 첫 실행 시 주의사항
- **macOS**: DMG 파일을 열어 `독도 Apps-Dock` 아이콘을 `Applications` 폴더로 끌어다 놓아 설치합니다.
  - Apple Developer ID로 서명·공증된 릴리즈는 별도 해제 없이 바로 실행할 수 있습니다.
  - 미서명/로컬 빌드의 경우 `xattr -cr "/Applications/독도 Apps-Dock.app"` 또는 `시스템 설정 > 개인정보 보호 및 보안 > 확인 없이 열기`로 실행하세요.
- **Windows**: 설치 파일 실행 시 **SmartScreen** 경고가 나타나면 **추가 정보 > 실행**을 클릭하세요.

### 개발 및 빌드

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide Icons
- **Desktop / Backend**: Tauri v2, Rust

```bash
npm install
npm run tauri dev
npm run tauri build
```

### 개인정보처리방침

독도(Dock-do)는 사용자의 어떠한 개인정보도 수집하지 않으며, 앱 실행 시 GitHub Releases API를 통한 최신 버전 확인 외에 외부 서버로 데이터를 전송하지 않습니다.

---

## 🇺🇸 English

An independent **cross-platform (macOS / Windows) secondary Dock**, inspired by Dokdo.  
Easily register and launch apps installed on external drives or custom directories outside standard app folders.

### Key Features

- **Independent Dock**: Runs separately from the system Dock / taskbar with tray icon controls for Show/Hide, Settings, and Quit.
- **Flexible Positioning & Window Modes**: Docked edges (Top / Bottom / Left / Right), Floating (Horizontal / Vertical), and Free-resize window mode with auto-fit.
- **Auto-Hide & 4 Motion Presets**: Available in docked modes with **Easing / Mickey-Mousing / Spring / Pop** animations and configurable show/hide durations (`0.1s – 3.0s`). Mutually exclusive with `Always on Top`.
- **Prevent Window Overlap (Screen Area Reservation)**: Uses Win32 AppBar (`SHAppBarMessage`) on Windows to reserve screen space like the taskbar, and macOS Accessibility API (`AXUIElement`) to smoothly nudge overlapping windows away with ease-out easing and configurable gap (`0–40px`).
- **Running App Indicator**: Shows a compact green play badge at the bottom-right corner of running app icons.
- **Multi-Monitor & Work Area Aware**: Assign a target display and automatically reposition above the macOS Dock / Windows taskbar using `work_area` when monitors are connected or disconnected.
- **Effortless App Management**: Drag-and-drop or `+` button registration, hover tooltips & customizable borders, and context menu (Open, Reveal in Folder, Change Icon, Remove).
- **Transparent Margin Click-Through**: Automatically passes clicks through invisible tooltip margins so underlying window drag bars and toolbars remain clickable.
- **Modern Settings UI**: Wide 3-column / 2-column grid layout with equalized card heights, interactive `16:9` / `16:10` monitor preview position selector with smooth GPU-accelerated alignment animation, **Light/Dark theme** & **Korean/English** instant toggle, and icon-based header buttons.
- **System Integration & Update Alerts**: Launch at startup on macOS / Windows and automatic GitHub release checks with in-app markdown release notes.

### Download & Installation

Download the latest installers from [GitHub Releases](https://github.com/creatorjosephkr/dock-do/releases/latest):

- **macOS (Apple Silicon - M1 / M2 / M3 / M4, etc.)**: `Dock-do-*-macOS-ARM.dmg`
- **macOS (Intel)**: `Dock-do-*-macOS-intel.dmg`
- **Windows (64-bit)**: `Dock-do-*-WIndows.exe`

#### First Launch Notes
- **macOS**: Open the DMG and drag `독도 Apps-Dock` into the `Applications` folder. Signed & notarized releases open directly. For unsigned local builds, run `xattr -cr "/Applications/독도 Apps-Dock.app"` or allow it in **System Settings > Privacy & Security**.
- **Windows**: If **SmartScreen** appears, click **More info > Run anyway**.

### Development & Build

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide Icons
- **Desktop / Backend**: Tauri v2, Rust

```bash
npm install
npm run tauri dev
npm run tauri build
```

### Privacy Policy

Dock-do does not collect any personal information and sends no data to external servers other than checking GitHub Releases API for updates.
