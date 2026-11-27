export const IPC = {
  // App & Window control
  APP_CAPABILITIES: 'app:capabilities',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximize-toggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_MAXIMIZED_EVENT: 'window:maximized-event',
  WINDOW_SHOW_MAIN: 'window:show-main',
  WINDOW_HIDE_TO_BAR: 'window:hide-to-bar',
  FLOATING_BAR_SHOW: 'floating-bar:show',
  FLOATING_BAR_HIDE: 'floating-bar:hide',
  FLOATING_BAR_TOGGLE: 'floating-bar:toggle',
  FLOATING_BAR_MOVE: 'floating-bar:move',
  FLOATING_BAR_MINIMIZE_TO_TRAY: 'floating-bar:minimize-to-tray',
  FLOATING_BAR_HINT_STATE: 'floating-bar:hint-state',
  FLOATING_BAR_HINT_DISMISS: 'floating-bar:hint-dismiss',

  // Config
  CONFIG_GET: 'config:get',
  CONFIG_UPDATE: 'config:update',
  CONFIG_PICK_DIR: 'config:pick-dir',
  CONFIG_RESET_HOTKEYS: 'config:reset-hotkeys',

  // Sources & Display & Region
  SOURCES_LIST: 'sources:list',
  DISPLAYS_LIST: 'displays:list',
  DISPLAY_PREPARE_SELECT: 'display:prepare-select',
  REGION_START_SELECT: 'region:start-select',
  REGION_INIT_EVENT: 'region:init-event',
  REGION_CONFIRM: 'region:confirm',
  REGION_CANCEL: 'region:cancel',
  REGION_FRAME_SHOW: 'region:frame-show',
  REGION_FRAME_HIDE: 'region:frame-hide',

  // Audio system status
  AUDIO_SYSTEM_MUTE_STATUS: 'audio:system-mute-status',

  // Recording session I/O & encoding
  REC_BEGIN: 'rec:begin',
  REC_CHUNK: 'rec:chunk',
  REC_FINISH: 'rec:finish',
  REC_DISCARD: 'rec:discard',
  REC_SAVE_PROGRESS: 'rec:save-progress',

  // Library management
  LIBRARY_LIST: 'library:list',
  LIBRARY_RENAME: 'library:rename',
  LIBRARY_TRASH: 'library:trash',
  LIBRARY_REVEAL: 'library:reveal',
  LIBRARY_OPEN_FILE: 'library:open-file',
  LIBRARY_OPEN_DIR: 'library:open-dir',
  LIBRARY_COPY_PATH: 'library:copy-path',
  LIBRARY_GET_MEDIA_URL: 'library:get-media-url',

  // Live state sync & remote commands (MainWindow <-> FloatingBar <-> Global Hotkeys)
  SYNC_STATE_PUSH: 'sync:state-push',
  SYNC_STATE_EVENT: 'sync:state-event',
  REMOTE_ACTION_DISPATCH: 'remote:action-dispatch',
  REMOTE_ACTION_EVENT: 'remote:action-event',
  HOTKEY_STATUS_GET: 'hotkey:status-get',
  HOTKEY_STATUS_EVENT: 'hotkey:status-event',
  REGION_SELECTED_EVENT: 'region:selected-event',
  SYSTEM_CAPTURE_RECOVER: 'system:capture-recover',
  SELFTEST_PLAY_TONE: 'selftest:play-tone',
  SELFTEST_STOP_TONE: 'selftest:stop-tone',
  SELFTEST_REPORT: 'selftest:report'
} as const;
