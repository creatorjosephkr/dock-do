<img width="1672" height="941" alt="독도와 닮은 맥OS 독 앱 소개" src="https://github.com/user-attachments/assets/cb85478f-92ee-439c-807f-f5f327cd2831" />

# 독도 (Dock-do)

대한민국의 독도처럼 시스템 기본 Dock에서 떨어져 독립적으로 동작하는 **크로스플랫폼(macOS / Windows) 세컨드 Dock**입니다.  
외장 드라이브나 사용자 지정 폴더 등 비표준 경로에 설치된 앱을 간편하게 등록하고 빠르게 실행할 수 있습니다.

---

## 주요 기능

- **독립 실행**: 시스템 기본 Dock / 작업 표시줄과 별개로 동작하며, 트레이 아이콘으로 표시·숨김·설정·종료를 제어할 수 있습니다.
- **다양한 위치 및 창 모드**: 화면 상/하/좌/우 고정형, 자유 이동형(가로/세로), 자유 창 크기 조절(Fit 버튼으로 아이콘 수에 맞춰 자동 크기 맞춤)을 지원합니다.
- **멀티 모니터 지원**: 2개 이상의 디스플레이 연결 시 대상 모니터 지정 및 위치를 기억합니다.
- **간편한 앱 등록**: 폴더에서 앱 아이콘 드래그앤드롭 또는 `+` 버튼으로 직접 추가할 수 있습니다. (Windows 바탕화면 바로가기 드롭 시 바탕화면 아이콘 자동 정리)
- **직관적인 인터랙션**: 아이콘 Hover 툴팁 및 강조 테두리(색상·두께·투명도), 구석 설정 버튼, 우클릭 메뉴(실행·폴더에서 보기·커스텀 아이콘 변경·제거)를 제공합니다.
- **세밀한 외관 설정**: 배경색·투명도·유리 효과(Blur), 창 테두리·모서리 라운드, 아이콘 크기·간격·정렬을 실시간 미리보기 후 선택 저장할 수 있습니다.
- **시스템 통합**: macOS / Windows 시작 시 자동 실행, 시스템 언어(한국어/영어) 자동 적용, 다크 테마 고정을 지원합니다.
- **자동 업데이트 알림**: 앱 실행 시 GitHub 최신 릴리즈 버전을 확인하여 새 버전이 있으면 마크다운 형식의 업데이트 내역 모달과 다운로드 링크를 제공합니다. (다운로드 페이지 열기 시 앱 자동 종료)

---

## 다운로드 및 설치

최신 설치 파일은 [GitHub Releases](https://github.com/creatorjosephkr/dock-do/releases/latest) 페이지에서 다운로드할 수 있습니다.

- **macOS (Apple Silicon - M1 / M2 / M3 / M4 등)**: `Dock-do-*-macOS-ARM.dmg`
- **macOS (Intel)**: `Dock-do-*-macOS-intel.dmg`
- **Windows (64-bit)**: `Dock-do-*-WIndows.exe`

### 첫 실행 시 주의사항

#### macOS
1. DMG 파일을 열어 `독도 Apps-Dock` 아이콘을 `Applications` 폴더로 끌어다 놓아 설치합니다.
2. Apple Developer 유료 인증서로 공증되지 않은 오픈소스 앱이므로 첫 실행 시 **"손상되었기 때문에 열 수 없습니다"** 또는 **"확인되지 않은 개발자"** 경고가 표시될 수 있습니다.
3. 아래 방법 중 하나로 실행할 수 있습니다.
   - **터미널 명령어(권장)**:
     ```bash
     xattr -cr "/Applications/독도 Apps-Dock.app"
     ```
   - **시스템 설정**: `시스템 설정 > 개인정보 보호 및 보안` 하단에서 **확인 없이 열기** 클릭

#### Windows
- 설치 파일 실행 시 **Windows의 PC 보호(SmartScreen)** 창이 나타나면 **추가 정보 > 실행**을 클릭해 설치를 진행하세요.

---

## 개발 및 빌드

### 기술 스택
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide Icons
- **Desktop / Backend**: Tauri v2, Rust

### 로컬 실행 및 빌드
```bash
# 의존성 설치
npm install

# 개발 모드 실행
npm run tauri dev

# 프로덕션 빌드
npm run tauri build
```

---

## 개인정보처리방침

독도(Dock-do)는 사용자의 어떠한 개인정보도 수집하지 않으며, 앱 실행 시 GitHub Releases API를 통한 최신 버전 확인 외에 외부 서버로 데이터를 전송하지 않습니다.
