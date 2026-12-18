export type AppLocale = "ko" | "en";

export function detectSystemLocale(): AppLocale {
  const lang = (navigator.language || "en").toLowerCase();
  return lang.startsWith("ko") ? "ko" : "en";
}

const KO = {
  appName: "독도 (Dock-do)",
  settingsTitle: "독도 (Dock-do) 설정",
  settingsSubtitle: "변경 후 상단의 저장 버튼을 눌러 적용하세요",
  saveSettings: "설정 저장",
  savedNotice: "저장됨",
  closeWindow: "닫기",
  unsavedTitle: "변경 사항을 저장할까요?",
  unsavedDesc: "저장하지 않은 설정이 있습니다. 창을 닫기 전에 저장하시겠습니까?",
  saveAndClose: "저장 후 닫기",
  discardAndClose: "저장 안 함",
  cancel: "취소",
  sponsor: "후원하기",
  sponsorDesc: "독도(Dock-do) 개발을 응원해 주셔서 감사합니다.",
  kakaobank: "카카오뱅크",
  paypal: "PayPal",
  paypalLinkLabel: "PayPal 후원 페이지 열기",
  privacyPolicy: "개인정보처리방침",
  privacyDesc:
    "독도(Dock-do)는 사용자의 어떠한 개인정보도 수집하지 않으며, 외부 서버로 전송되는 데이터도 전혀 없습니다. 따라서 개인정보 처리방침에 대한 별도의 세부 내용을 고지하지 않습니다.",
  confirm: "확인",
  dragToMove: "드래그하여 독도 이동",
  pathMissing: "경로를 찾을 수 없음",
  pathMissingTag: "(경로 없음)",
  addApp: "앱 추가",
  dragAppsHere: "앱을 드래그해 추가",
  dockSettings: "독도 설정",
  fitToIcons: "아이콘에 맞춰 창 크기 자동 맞춤",
  launch: "실행",
  revealInFolder: "폴더에서 보기",
  changeIcon: "아이콘 변경",
  removeFromDock: "독도에서 제거",
  pickAppsTitle: "독도에 추가할 앱 선택",
  pickIconTitle: "커스텀 아이콘 이미지 선택",

  tabLayout: "배치 · 아이콘",
  tabAppearance: "외관 · 테두리",
  tabApps: "앱 관리",
  tabSystem: "시스템",

  posBottom: "하단 고정",
  posTop: "상단 고정",
  posLeft: "좌측 고정",
  posRight: "우측 고정",
  posFloating: "자유 이동",

  alignStart: "시작 (좌/상)",
  alignCenter: "중앙",
  alignEnd: "끝 (우/하)",

  secPosition: "독도 위치 모드",
  targetMonitor: "대상 모니터",
  primaryBadge: "기본",
  floatingDirection: "자유 이동 방향 / 형태",
  horizontal: "가로",
  vertical: "세로",
  freeWindow: "자유 창 (크기 조절)",
  freeWindowHint: "창의 오른쪽/하단 모서리를 드래그해 가로·세로 비율을 자유롭게 조절할 수 있습니다.",
  alignment: "정렬 방식",
  edgeOffset: "화면 가장자리 여백",

  secIcons: "아이콘 크기 및 간격",
  iconSize: "아이콘 크기",
  iconGap: "아이콘 간격",
  dockPadding: "독도 내부 여백",

  secHover: "호버 효과 및 표시 옵션",
  hoverBorderColor: "호버 아이콘 테두리 색상",
  hoverBorderOpacity: "호버 테두리 불투명도",
  hoverBorderWidth: "호버 테두리 두께",
  showAddButton: "독도에 '+' 추가 버튼 표시",
  alwaysOnTop: "항상 위 (다른 앱 위에 항상 표시)",

  secBackground: "배경 스타일",
  backgroundColor: "배경색",
  backgroundOpacity: "배경 불투명도",
  backdropBlur: "배경 흐림 효과 (유리 질감)",

  secBorder: "독도 테두리 설정",
  borderColor: "테두리 색상",
  borderOpacity: "테두리 불투명도",
  borderWidth: "테두리 두께",
  borderRadius: "앱 창 모서리 라운드",

  secRegisteredApps: "등록된 앱 목록",
  emptyAppsHint:
    "등록된 앱이 없습니다. 상단의 '앱 추가' 버튼을 누르거나 독도 위로 앱을 드래그해 추가하세요.",
  moveUp: "위로 이동",
  moveUpDesc: "목록에서 한 칸 위로 이동",
  moveDown: "아래로 이동",
  moveDownDesc: "목록에서 한 칸 아래로 이동",
  reorderApp: "순서 변경",
  reorderAppDesc: "드래그하여 앱 순서를 변경합니다",
  customIcon: "아이콘 변경",
  customIconDesc: "이미지 파일로 앱 아이콘 교체",
  revealInFolderDesc: "앱이 설치된 폴더 열기",
  remove: "제거",
  removeDesc: "독도 목록에서 이 앱 삭제",

  secAutostart: "시작 프로그램",
  autostartLabel: "Mac / Windows 시작 시 독도 자동 실행",
  autostartFailed: "자동 실행 설정 변경 실패",

  secReset: "설정 초기화",
  resetDesc:
    "등록된 앱 목록은 유지하고 외관/배치 설정만 기본값으로 되돌립니다.",
  resetBtn: "초기화",

  secAbout: "정보",
  aboutDesc:
    "대한민국의 독도처럼 시스템 기본 Dock에서 떨어져 독립적으로 동작하는 크로스플랫폼 세컨드 Dock입니다.",

  updateTitle: "새 버전이 출시되었습니다",
  updateSubtitle: "최신 릴리즈가 있습니다. 변경 사항을 확인하고 업데이트하세요.",
  updateCurrentVersion: "현재 버전",
  updateLatestVersion: "최신 버전",
  updateNoNotes: "릴리즈 노트가 제공되지 않았습니다.",
  updateLater: "나중에",
  updateDownload: "다운로드 페이지 열기",
  updateDownloadHint: "다운로드 페이지를 열면 앱이 자동으로 종료됩니다.",
};

const EN: typeof KO = {
  appName: "Dock-do",
  settingsTitle: "Dock-do Settings",
  settingsSubtitle: "Click Save above to apply your changes",
  saveSettings: "Save",
  savedNotice: "Saved",
  closeWindow: "Close",
  unsavedTitle: "Save changes?",
  unsavedDesc: "You have unsaved settings. Would you like to save before closing?",
  saveAndClose: "Save & Close",
  discardAndClose: "Don't Save",
  cancel: "Cancel",
  sponsor: "Sponsor",
  sponsorDesc: "Thank you for supporting Dock-do development.",
  kakaobank: "KakaoBank",
  paypal: "PayPal",
  paypalLinkLabel: "Open PayPal Donation Page",
  privacyPolicy: "Privacy Policy",
  privacyDesc:
    "Dock-do does not collect any personal information and transmits no data to external servers. Therefore, no separate detailed privacy policy is required or disclosed.",
  confirm: "OK",
  dragToMove: "Drag to move Dock-do",
  pathMissing: "Path not found",
  pathMissingTag: "(Missing)",
  addApp: "Add App",
  dragAppsHere: "Drop apps here",
  dockSettings: "Dock-do Settings",
  fitToIcons: "Fit window to icons",
  launch: "Open",
  revealInFolder: "Reveal in Folder",
  changeIcon: "Change Icon",
  removeFromDock: "Remove from Dock-do",
  pickAppsTitle: "Select apps to add to Dock-do",
  pickIconTitle: "Select custom icon image",

  tabLayout: "Layout & Icons",
  tabAppearance: "Appearance",
  tabApps: "Apps",
  tabSystem: "System",

  posBottom: "Bottom",
  posTop: "Top",
  posLeft: "Left",
  posRight: "Right",
  posFloating: "Floating",

  alignStart: "Start",
  alignCenter: "Center",
  alignEnd: "End",

  secPosition: "Dock Position",
  targetMonitor: "Target Display",
  primaryBadge: "Primary",
  floatingDirection: "Floating Layout",
  horizontal: "Horizontal",
  vertical: "Vertical",
  freeWindow: "Free Window",
  freeWindowHint: "Drag the right/bottom edges or corner to freely resize the dock window.",
  alignment: "Alignment",
  edgeOffset: "Screen Edge Margin",

  secIcons: "Icon Size & Spacing",
  iconSize: "Icon Size",
  iconGap: "Icon Spacing",
  dockPadding: "Dock Padding",

  secHover: "Hover & Display",
  hoverBorderColor: "Hover Border Color",
  hoverBorderOpacity: "Hover Border Opacity",
  hoverBorderWidth: "Hover Border Width",
  showAddButton: "Show '+' Add Button",
  alwaysOnTop: "Always on Top (Stay above other apps)",

  secBackground: "Background",
  backgroundColor: "Background Color",
  backgroundOpacity: "Background Opacity",
  backdropBlur: "Backdrop Blur (Glass)",

  secBorder: "Dock Border",
  borderColor: "Border Color",
  borderOpacity: "Border Opacity",
  borderWidth: "Border Width",
  borderRadius: "Window Corner Radius",

  secRegisteredApps: "Registered Apps",
  emptyAppsHint:
    "No apps registered yet. Click 'Add App' above or drag and drop apps onto Dock-do.",
  moveUp: "Move Up",
  moveUpDesc: "Move one slot up in the list",
  moveDown: "Move Down",
  moveDownDesc: "Move one slot down in the list",
  reorderApp: "Reorder",
  reorderAppDesc: "Drag to reorder apps",
  customIcon: "Change Icon",
  customIconDesc: "Replace app icon with an image",
  revealInFolderDesc: "Open the folder containing this app",
  remove: "Remove",
  removeDesc: "Remove this app from Dock-do",

  secAutostart: "Startup",
  autostartLabel: "Launch Dock-do automatically on Mac / Windows startup",
  autostartFailed: "Failed to update autostart",

  secReset: "Reset Settings",
  resetDesc:
    "Keep registered apps and restore layout & appearance settings to defaults.",
  resetBtn: "Reset",

  secAbout: "About",
  aboutDesc:
    "An independent cross-platform secondary dock for macOS and Windows, inspired by Dokdo.",

  updateTitle: "A New Version is Available",
  updateSubtitle: "A new release has been published. Review the release notes below.",
  updateCurrentVersion: "Current",
  updateLatestVersion: "Latest",
  updateNoNotes: "No release notes provided.",
  updateLater: "Later",
  updateDownload: "Open Download Page",
  updateDownloadHint: "Opening the download page will close Dock-do.",
};

export function useStrings() {
  const locale = detectSystemLocale();
  return locale === "ko" ? KO : EN;
}
