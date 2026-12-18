import os
import unicodedata

application = defines.get("app", "Dock-do.app").rstrip("/")
appname = os.path.basename(application)

format = "UDZO"
compression_level = 9
files = [application]
symlinks = {"Applications": "/Applications"}

background = "src-tauri/dmg-background.png"
window_rect = ((200, 120), (660, 400))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
sidebar_width = 0

icon_size = 112
text_size = 13

icon_locations = {
    appname: (180, 190),
    unicodedata.normalize("NFC", appname): (180, 190),
    unicodedata.normalize("NFD", appname): (180, 190),
    "Applications": (480, 190),
}
