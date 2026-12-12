#!/usr/bin/env python3
"""
HeroJuvicks Studio - Janela desktop (PyQt6 + QtWebEngine).

Envolve a interface web premium (http://127.0.0.1:7777) numa janela nativa,
sem iniciar nem encerrar o backend. Se o servidor estiver desligado, mostra
uma tela de conexao com botao para tentar novamente.

Uso:
    .venv\\Scripts\\python.exe desktop\\herojuvicks_qt.py
    .venv\\Scripts\\python.exe desktop\\herojuvicks_qt.py --url http://127.0.0.1:7777
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

from PyQt6.QtCore import (
    QEvent,
    QSettings,
    QSize,
    Qt,
    QTimer,
    QUrl,
)
from PyQt6.QtGui import (
    QAction,
    QColor,
    QDesktopServices,
    QFont,
    QIcon,
    QKeySequence,
    QPainter,
    QPainterPath,
    QPalette,
    QPixmap,
)
from PyQt6.QtNetwork import (
    QNetworkAccessManager,
    QNetworkReply,
    QNetworkRequest,
)
from PyQt6.QtWidgets import (
    QApplication,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QMenu,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QStackedWidget,
    QSystemTrayIcon,
    QVBoxLayout,
    QWidget,
)

try:
    from PyQt6.QtWebEngineCore import QWebEngineDownloadRequest, QWebEngineSettings
    from PyQt6.QtWebEngineWidgets import QWebEngineView

    WEBENGINE_OK = True
    WEBENGINE_ERROR = ""
except ImportError as exc:  # pragma: no cover - depende do ambiente
    WEBENGINE_OK = False
    WEBENGINE_ERROR = str(exc)

APP_NAME = "HeroJuvicks Studio"
APP_VERSION = "1.0.0"
DEFAULT_URL = "http://127.0.0.1:7777"
PROJECT_ROOT = Path(__file__).resolve().parents[1]
ICON_CANDIDATES = (
    PROJECT_ROOT / "icon_master.png",
)
HEALTH_INTERVAL_MS = 15_000
OFFLINE_POLL_MS = 5_000
AUTO_RETRIES = 1
RETRY_DELAY_MS = 700
HEALTH_TIMEOUT_MS = 1500

BASE_URL = DEFAULT_URL


# ---------------------------------------------------------------------------
# Identidade visual
# ---------------------------------------------------------------------------
APP_QSS = """
* {
    font-family: "Segoe UI Variable", "Segoe UI", Arial, sans-serif;
}
QWidget#connectRoot {
    background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
                                stop:0 #0b1019, stop:0.55 #090d15, stop:1 #070a10);
}
QFrame#connectCard {
    background: rgba(17, 22, 34, 235);
    border: 1px solid rgba(148, 163, 184, 46);
    border-radius: 20px;
}
QLabel#title {
    color: #edf2f7;
    font-size: 25px;
    font-weight: 800;
}
QLabel#subtitle {
    color: #a0adbd;
    font-size: 13px;
}
QLabel#status {
    font-size: 13px;
    font-weight: 600;
}
QLabel#status[state="checking"] { color: #f3c879; }
QLabel#status[state="online"]   { color: #74d9a0; }
QLabel#status[state="offline"]  { color: #f17a87; }
QLabel#detail {
    color: #68778a;
    font-size: 11px;
}
QLabel#hint {
    color: #a0adbd;
    font-size: 12px;
}
QLabel#api {
    color: #68778a;
    font-size: 10px;
}
QLabel#footer {
    color: #4d5a6b;
    font-size: 10px;
}
QPushButton#primary {
    background: #74d9a0;
    color: #07130d;
    border: none;
    border-radius: 10px;
    padding: 11px 24px;
    font-size: 13px;
    font-weight: 700;
}
QPushButton#primary:hover   { background: #8ae6b3; }
QPushButton#primary:pressed { background: #5fc48a; }
QPushButton#primary:disabled {
    background: #1d3a2c;
    color: #68778a;
}
QPushButton#secondary {
    background: transparent;
    color: #67d5e5;
    border: 1px solid rgba(103, 213, 229, 90);
    border-radius: 10px;
    padding: 11px 24px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton#secondary:hover {
    background: rgba(103, 213, 229, 20);
    border-color: #67d5e5;
}
QPushButton#link {
    background: transparent;
    color: #68778a;
    border: none;
    font-size: 11px;
    text-decoration: underline;
}
QPushButton#link:hover { color: #67d5e5; }
QProgressBar {
    background: #16202d;
    border: none;
    border-radius: 2px;
    min-height: 4px;
    max-height: 4px;
}
QProgressBar::chunk {
    background: #67d5e5;
    border-radius: 2px;
}
QStatusBar {
    background: #0a0e15;
    border-top: 1px solid #1a2230;
    color: #a0adbd;
    font-size: 11px;
}
QStatusBar QLabel { font-size: 11px; }
QMenuBar {
    background: #0b0f17;
    color: #edf2f7;
    border-bottom: 1px solid #1a2230;
    padding: 2px 6px;
    font-size: 12px;
}
QMenuBar::item {
    background: transparent;
    border-radius: 6px;
    padding: 6px 10px;
}
QMenuBar::item:selected { background: #17202e; }
QMenuBar::item:pressed  { background: #1d2838; }
QMenu {
    background: #111622;
    color: #edf2f7;
    border: 1px solid #233044;
    padding: 6px;
    font-size: 12px;
}
QMenu::item {
    border-radius: 6px;
    padding: 7px 28px 7px 12px;
}
QMenu::item:selected { background: #1b2636; }
QMenu::separator {
    background: #233044;
    height: 1px;
    margin: 5px 8px;
}
QToolTip {
    background: #111622;
    color: #edf2f7;
    border: 1px solid #2a3548;
    padding: 4px;
}
"""


def _dark_palette() -> QPalette:
    palette = QPalette()
    roles = {
        QPalette.ColorRole.Window: "#0b0f17",
        QPalette.ColorRole.WindowText: "#edf2f7",
        QPalette.ColorRole.Base: "#111622",
        QPalette.ColorRole.AlternateBase: "#0d111b",
        QPalette.ColorRole.Text: "#edf2f7",
        QPalette.ColorRole.Button: "#111622",
        QPalette.ColorRole.ButtonText: "#edf2f7",
        QPalette.ColorRole.Highlight: "#2f8f63",
        QPalette.ColorRole.HighlightedText: "#07130d",
        QPalette.ColorRole.ToolTipBase: "#111622",
        QPalette.ColorRole.ToolTipText: "#edf2f7",
        QPalette.ColorRole.PlaceholderText: "#68778a",
        QPalette.ColorRole.Link: "#67d5e5",
    }
    for role, color in roles.items():
        palette.setColor(role, QColor(color))
    return palette


def _icon_path() -> Path | None:
    for candidate in ICON_CANDIDATES:
        if candidate.exists():
            return candidate
    return None


def _rounded_pixmap(path: Path, size: int, radius: int) -> QPixmap | None:
    src = QPixmap(str(path))
    if src.isNull():
        return None

    scale = 2
    target = size * scale
    scaled = src.scaled(
        target,
        target,
        Qt.AspectRatioMode.KeepAspectRatioByExpanding,
        Qt.TransformationMode.SmoothTransformation,
    )
    x = max(0, (scaled.width() - target) // 2)
    y = max(0, (scaled.height() - target) // 2)
    scaled = scaled.copy(x, y, target, target)

    out = QPixmap(target, target)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    clip = QPainterPath()
    clip.addRoundedRect(0, 0, target, target, radius * scale, radius * scale)
    painter.setClipPath(clip)
    painter.drawPixmap(0, 0, scaled)
    painter.end()
    out.setDevicePixelRatio(scale)
    return out


def _fallback_icon(size: int = 64) -> QIcon:
    """Gera um icone simples HJ quando nenhum arquivo de icone existe."""
    pixmap = QPixmap(size, size)
    pixmap.fill(Qt.GlobalColor.transparent)

    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    path = QPainterPath()
    path.addRoundedRect(0, 0, size, size, size * 0.24, size * 0.24)
    painter.fillPath(path, QColor("#0f1723"))
    painter.setPen(QColor("#74d9a0"))
    font = QFont("Segoe UI", int(size * 0.34))
    font.setBold(True)
    painter.setFont(font)
    painter.drawText(
        pixmap.rect(),
        Qt.AlignmentFlag.AlignCenter,
        "HJ",
    )
    painter.end()
    return QIcon(pixmap)


def _app_icon() -> QIcon:
    icon = _icon_path()
    if icon:
        rounded = _rounded_pixmap(icon, 64, 16)
        if rounded is not None:
            return QIcon(rounded)
    return _fallback_icon()


def _enable_dark_titlebar(widget: QWidget) -> None:
    """Ativa a barra de titulo escura do Windows 10/11 (ignora falhas)."""
    if sys.platform != "win32":
        return
    try:
        import ctypes

        hwnd = int(widget.winId())
        enabled = ctypes.c_int(1)
        for attribute in (20, 19):  # DWMWA_USE_IMMERSIVE_DARK_MODE (novo/antigo)
            if (
                ctypes.windll.dwmapi.DwmSetWindowAttribute(
                    hwnd, attribute, ctypes.byref(enabled), ctypes.sizeof(enabled)
                )
                == 0
            ):
                break
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Janela principal
# ---------------------------------------------------------------------------
class MainWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self._settings = QSettings("HeroJuvicks", "StudioDesktop")
        self._web_loaded = False
        self._auto_retries = AUTO_RETRIES
        self._health_reply: QNetworkReply | None = None
        self._devtools: QWebEngineView | None = None
        self._dark_titlebar_applied = False
        self._tray: QSystemTrayIcon | None = None
        self._really_quit = False

        self.setWindowTitle(f"{APP_NAME} — HUD Builder")
        self.setMinimumSize(980, 680)
        icon = _icon_path()
        if icon:
            self.setWindowIcon(QIcon(str(icon)))

        self._stack = QStackedWidget(self)
        self.setCentralWidget(self._stack)
        self._connect_page = self._build_connect_page()
        self._stack.addWidget(self._connect_page)

        self._view = self._build_web_view()
        self._stack.addWidget(self._view)
        self._stack.setCurrentWidget(self._connect_page)

        self._net = QNetworkAccessManager(self)
        self._build_menus()
        self._build_statusbar()
        self._build_tray()

        self._retry_timer = QTimer(self)
        self._retry_timer.setSingleShot(True)
        self._retry_timer.setInterval(RETRY_DELAY_MS)
        self._retry_timer.timeout.connect(self._start_health_check)

        self._poll_timer = QTimer(self)
        self._poll_timer.setInterval(HEALTH_INTERVAL_MS)
        self._poll_timer.timeout.connect(self._start_health_check)
        self._poll_timer.start()

        self._restore_geometry()
        QTimer.singleShot(250, self._start_health_check)

    # ------------------------------------------------------------------ UI
    def _build_connect_page(self) -> QWidget:
        root = QWidget(self)
        root.setObjectName("connectRoot")

        outer = QVBoxLayout(root)
        outer.setContentsMargins(32, 28, 32, 20)
        outer.setSpacing(0)
        outer.addStretch(1)

        card = QFrame(root)
        card.setObjectName("connectCard")
        card.setFixedWidth(620)

        card_layout = QVBoxLayout(card)
        card_layout.setContentsMargins(46, 38, 46, 30)
        card_layout.setSpacing(12)

        logo = QLabel(card)
        logo.setAlignment(Qt.AlignmentFlag.AlignCenter)
        logo.setFixedSize(88, 88)
        icon = _icon_path()
        pixmap = _rounded_pixmap(icon, 88, 22) if icon else None
        if pixmap is not None:
            logo.setPixmap(pixmap)
        else:
            logo.setText("HJ")
            logo.setStyleSheet(
                "border-radius: 22px;"
                "background: qlineargradient(x1:0, y1:0, x2:1, y2:1,"
                " stop:0 #8be0e8, stop:1 #8fd9ae);"
                "color: #09131a; font-size: 28px; font-weight: 800;"
            )
        card_layout.addWidget(logo, alignment=Qt.AlignmentFlag.AlignHCenter)

        title = QLabel("HEROJUVICKS STUDIO", card)
        title.setObjectName("title")
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title_font = QFont(title.font())
        title_font.setLetterSpacing(QFont.SpacingType.AbsoluteSpacing, 2.4)
        title.setFont(title_font)
        card_layout.addWidget(title)

        subtitle = QLabel("Construtor de APKs — janela desktop", card)
        subtitle.setObjectName("subtitle")
        subtitle.setAlignment(Qt.AlignmentFlag.AlignCenter)
        card_layout.addWidget(subtitle)

        card_layout.addSpacing(8)

        self._status_label = QLabel("Verificando servidor…", card)
        self._status_label.setObjectName("status")
        self._status_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self._status_label.setProperty("state", "checking")
        card_layout.addWidget(self._status_label)

        self._progress = QProgressBar(card)
        self._progress.setRange(0, 0)
        self._progress.setTextVisible(False)
        self._progress.setFixedWidth(260)
        card_layout.addWidget(self._progress, alignment=Qt.AlignmentFlag.AlignHCenter)

        self._detail_label = QLabel("", card)
        self._detail_label.setObjectName("detail")
        self._detail_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self._detail_label.setWordWrap(True)
        self._detail_label.hide()
        card_layout.addWidget(self._detail_label)

        card_layout.addSpacing(10)

        hint = QLabel(
            "Inicie o servidor pelo <b style='color:#67d5e5'>PAINEL_DE_CONTROLE.bat</b>"
            " (opção <b style='color:#edf2f7'>[2]</b>)<br>"
            "<span style='color:#68778a'>ou execute:</span> "
            "<span style='font-family:Consolas;color:#a0adbd'>"
            "backend\\.venv\\Scripts\\python.exe backend\\main.py</span>",
            card,
        )
        hint.setObjectName("hint")
        hint.setAlignment(Qt.AlignmentFlag.AlignCenter)
        hint.setWordWrap(True)
        hint.setTextFormat(Qt.TextFormat.RichText)
        card_layout.addWidget(hint)

        card_layout.addSpacing(12)

        buttons = QHBoxLayout()
        buttons.setSpacing(12)
        buttons.addStretch(1)

        self._retry_button = QPushButton("Tentar novamente", card)
        self._retry_button.setObjectName("primary")
        self._retry_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self._retry_button.setMinimumWidth(170)
        self._retry_button.clicked.connect(self.retry)
        buttons.addWidget(self._retry_button)

        browser_button = QPushButton("Abrir no navegador", card)
        browser_button.setObjectName("secondary")
        browser_button.setCursor(Qt.CursorShape.PointingHandCursor)
        browser_button.setMinimumWidth(170)
        browser_button.clicked.connect(self.open_in_browser)
        buttons.addWidget(browser_button)

        buttons.addStretch(1)
        card_layout.addLayout(buttons)

        copy_button = QPushButton("Copiar comando do servidor", card)
        copy_button.setObjectName("link")
        copy_button.setCursor(Qt.CursorShape.PointingHandCursor)
        copy_button.clicked.connect(self.copy_server_command)
        card_layout.addWidget(copy_button, alignment=Qt.AlignmentFlag.AlignHCenter)

        api_label = QLabel(f"API: {BASE_URL}/api/health", card)
        api_label.setObjectName("api")
        api_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        card_layout.addWidget(api_label)

        outer.addWidget(card, alignment=Qt.AlignmentFlag.AlignHCenter)
        outer.addStretch(1)

        footer = QLabel(f"{APP_NAME} • v{APP_VERSION} • 2026", root)
        footer.setObjectName("footer")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        outer.addWidget(footer)

        return root

    def _build_web_view(self) -> QWebEngineView:
        view = QWebEngineView(self)
        view.setStyleSheet("background: #080b12;")
        page = view.page()
        page.setBackgroundColor(QColor("#080b12"))
        view.loadFinished.connect(self._on_load_finished)

        settings = view.settings()
        for attribute in (
            QWebEngineSettings.WebAttribute.JavascriptEnabled,
            QWebEngineSettings.WebAttribute.LocalStorageEnabled,
            QWebEngineSettings.WebAttribute.ScrollAnimatorEnabled,
        ):
            settings.setAttribute(attribute, True)
        settings.setAttribute(
            QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False
        )

        profile = page.profile()
        profile.downloadRequested.connect(self._on_download_requested)
        return view

    def _build_menus(self) -> None:
        bar = self.menuBar()

        file_menu = bar.addMenu("&Arquivo")

        refresh_action = QAction("Atualizar", self)
        refresh_action.setShortcut(QKeySequence("F5"))
        refresh_action.triggered.connect(self.refresh)
        file_menu.addAction(refresh_action)

        browser_action = QAction("Abrir no navegador", self)
        browser_action.setShortcut(QKeySequence("Ctrl+Shift+B"))
        browser_action.triggered.connect(self.open_in_browser)
        file_menu.addAction(browser_action)

        emu_start_action = QAction("Abrir Emulador Android", self)
        emu_start_action.triggered.connect(self.open_emulator)
        file_menu.addAction(emu_start_action)

        emu_test_action = QAction("Testar último APK no Emulador", self)
        emu_test_action.triggered.connect(self.test_apk_emulator)
        file_menu.addAction(emu_test_action)

        emu_stop_action = QAction("Fechar Emulador Android", self)
        emu_stop_action.triggered.connect(self.close_emulator)
        file_menu.addAction(emu_stop_action)

        file_menu.addSeparator()

        quit_action = QAction("Sair", self)
        quit_action.setShortcut(QKeySequence("Ctrl+Q"))
        quit_action.triggered.connect(self.quit_app)
        file_menu.addAction(quit_action)

        view_menu = bar.addMenu("&Exibir")

        self._fullscreen_action = QAction("Tela cheia", self)
        self._fullscreen_action.setShortcut(QKeySequence("F11"))
        self._fullscreen_action.triggered.connect(self.toggle_fullscreen)
        view_menu.addAction(self._fullscreen_action)

        devtools_action = QAction("Ferramentas do desenvolvedor", self)
        devtools_action.setShortcut(QKeySequence("F12"))
        devtools_action.triggered.connect(self.open_devtools)
        view_menu.addAction(devtools_action)

        help_menu = bar.addMenu("A&juda")

        manual_action = QAction("Manual de instalação", self)
        manual_action.triggered.connect(self.open_manual)
        help_menu.addAction(manual_action)

        help_menu.addSeparator()

        about_action = QAction(f"Sobre o {APP_NAME}", self)
        about_action.triggered.connect(self.show_about)
        help_menu.addAction(about_action)

    def _build_statusbar(self) -> None:
        self._connection_label = QLabel("●  Verificando…", self)
        self._connection_label.setStyleSheet("color: #f3c879; font-weight: 600;")
        self._connection_label.setContentsMargins(0, 0, 8, 0)
        self.statusBar().addPermanentWidget(self._connection_label)
        self.statusBar().showMessage(f"Servidor: {BASE_URL}", 4000)

    # --------------------------------------------------------------- bandeja
    def _build_tray(self) -> None:
        if not QSystemTrayIcon.isSystemTrayAvailable():
            self._tray = None
            return

        self._tray = QSystemTrayIcon(_app_icon(), self)
        self._tray.setToolTip(f"{APP_NAME} — {BASE_URL}")

        menu = QMenu(self)

        show_action = QAction("Abrir janela", menu)
        show_action.triggered.connect(self.show_from_tray)
        menu.addAction(show_action)
        menu.setDefaultAction(show_action)

        refresh_action = QAction("Atualizar interface", menu)
        refresh_action.triggered.connect(self.refresh)
        menu.addAction(refresh_action)

        browser_action = QAction("Abrir no navegador", menu)
        browser_action.triggered.connect(self.open_in_browser)
        menu.addAction(browser_action)

        menu.addSeparator()

        emu_open_action = QAction("Abrir Emulador Android", menu)
        emu_open_action.triggered.connect(self.open_emulator)
        menu.addAction(emu_open_action)

        emu_test_action = QAction("Testar APK no Emulador", menu)
        emu_test_action.triggered.connect(self.test_apk_emulator)
        menu.addAction(emu_test_action)

        emu_stop_action = QAction("Fechar Emulador Android", menu)
        emu_stop_action.triggered.connect(self.close_emulator)
        menu.addAction(emu_stop_action)

        apks_action = QAction("Pasta dos APKs (APKpronto)", menu)
        apks_action.triggered.connect(self.open_apks_folder)
        menu.addAction(apks_action)

        setup_action = QAction("Etapas de Instalação", menu)
        setup_action.triggered.connect(self.open_installer)
        menu.addAction(setup_action)

        menu.addSeparator()

        quit_action = QAction("Sair", menu)
        quit_action.triggered.connect(self.quit_app)
        menu.addAction(quit_action)

        self._tray.setContextMenu(menu)
        self._tray.activated.connect(self._on_tray_activated)
        self._tray.show()

    def has_tray(self) -> bool:
        return self._tray is not None

    def _on_tray_activated(
        self, reason: QSystemTrayIcon.ActivationReason
    ) -> None:
        if reason in (
            QSystemTrayIcon.ActivationReason.Trigger,
            QSystemTrayIcon.ActivationReason.DoubleClick,
        ):
            self.show_from_tray()

    def show_from_tray(self) -> None:
        if self.isMinimized():
            self.setWindowState(
                self.windowState() & ~Qt.WindowState.WindowMinimized
            )
        self.show()
        self.raise_()
        self.activateWindow()

    def start_in_tray(self) -> None:
        """Inicia sem mostrar a janela; apenas o icone na bandeja."""
        if self._tray is None:
            self.show()
            return
        self._tray.show()
        self._tray.showMessage(
            APP_NAME,
            "A janela está na bandeja do sistema. Clique no ícone para abrir.",
            QSystemTrayIcon.MessageIcon.Information,
            6000,
        )

    def _notify_close_to_tray(self) -> None:
        if self._tray is None:
            return
        if self._settings.value("tray_close_hint", False, type=bool):
            return
        self._settings.setValue("tray_close_hint", True)
        self._tray.showMessage(
            APP_NAME,
            "A janela continua na bandeja. Use o menu do ícone para sair.",
            QSystemTrayIcon.MessageIcon.Information,
            6000,
        )

    def quit_app(self) -> None:
        self._really_quit = True
        self._settings.setValue("geometry", self.saveGeometry())
        if self._tray is not None:
            self._tray.hide()
        QApplication.quit()

    # --------------------------------------------------------------- estado
    def _set_connection_indicator(self, state: str) -> None:
        labels = {
            "online": ("●  Online", "#74d9a0"),
            "checking": ("●  Verificando…", "#f3c879"),
            "offline": ("●  Offline", "#f17a87"),
        }
        text, color = labels.get(state, labels["checking"])
        self._connection_label.setText(text)
        self._connection_label.setStyleSheet(
            f"color: {color}; font-weight: 600;"
        )
        if self._tray is not None:
            nomes = {
                "online": "Online",
                "checking": "Verificando",
                "offline": "Offline",
            }
            self._tray.setToolTip(
                f"{APP_NAME} — {BASE_URL}\n{nomes.get(state, 'Verificando')}"
            )

    def _set_connect_state(self, state: str, message: str, detail: str = "") -> None:
        self._status_label.setText(message)
        self._status_label.setProperty("state", state)
        self._status_label.style().unpolish(self._status_label)
        self._status_label.style().polish(self._status_label)

        self._progress.setVisible(state == "checking")
        self._retry_button.setEnabled(state != "checking")
        self._set_connection_indicator(state)

        if detail:
            self._detail_label.setText(detail)
            self._detail_label.show()
        else:
            self._detail_label.hide()

    # ----------------------------------------------------------------- rede
    def _start_health_check(self) -> None:
        if not WEBENGINE_OK or self._health_reply is not None:
            return

        request = QNetworkRequest(QUrl(f"{BASE_URL}/api/health"))
        request.setAttribute(
            QNetworkRequest.Attribute.CacheLoadControlAttribute,
            QNetworkRequest.CacheLoadControl.AlwaysNetwork,
        )
        try:
            request.setTransferTimeout(HEALTH_TIMEOUT_MS)
        except AttributeError:
            pass

        reply = self._net.get(request)
        self._health_reply = reply
        reply.finished.connect(self._on_health_reply)

    def _on_health_reply(self) -> None:
        reply = self._health_reply
        self._health_reply = None
        if reply is None:
            return

        online = False
        detail = ""
        if reply.error() == QNetworkReply.NetworkError.NoError:
            try:
                payload = json.loads(bytes(reply.readAll()).decode("utf-8", "replace"))
                online = payload.get("status") == "ok"
                if not online:
                    detail = "Resposta inesperada de /api/health."
            except Exception as exc:
                detail = f"Resposta inválida de /api/health: {exc}"
        else:
            detail = reply.errorString()

        reply.deleteLater()
        self._handle_health(online, detail)

    def _handle_health(self, online: bool, detail: str = "") -> None:
        self._poll_timer.setInterval(
            HEALTH_INTERVAL_MS if online else OFFLINE_POLL_MS
        )

        if online:
            self._retry_timer.stop()
            self._auto_retries = 0
            if not self._web_loaded:
                self._set_connect_state(
                    "checking", "Servidor online. Carregando interface…"
                )
                self._stack.setCurrentWidget(self._connect_page)
                self._view.setUrl(QUrl(f"{BASE_URL}/"))
            else:
                self._set_connection_indicator("online")
                if self._stack.currentWidget() is self._connect_page:
                    self._stack.setCurrentWidget(self._view)
                    self._view.reload()
            self.statusBar().showMessage(f"Conectado a {BASE_URL}", 4000)
            return

        # Servidor indisponível
        if self._web_loaded:
            # Não arranca o usuário da tela atual; apenas sinaliza no rodapé.
            self._set_connection_indicator("offline")
            self.statusBar().showMessage(
                "Servidor não respondeu. A interface continua aberta.", 6000
            )
            return

        if self._auto_retries > 0:
            self._auto_retries -= 1
            self._set_connect_state(
                "checking",
                "Servidor ainda não respondeu. Tentando novamente…",
                detail,
            )
            self._retry_timer.start()
            return

        self._set_connect_state(
            "offline",
            "Servidor offline na porta 7777.",
            detail or "Nenhuma resposta de /api/health.",
        )
        self._stack.setCurrentWidget(self._connect_page)

    def _on_load_finished(self, ok: bool) -> None:
        if ok:
            self._web_loaded = True
            self._auto_retries = 0
            self._retry_timer.stop()
            self._stack.setCurrentWidget(self._view)
            self._set_connection_indicator("online")
            self.statusBar().showMessage("Interface carregada.", 3000)
            return

        self._web_loaded = False
        self._stack.setCurrentWidget(self._connect_page)
        self._set_connect_state(
            "offline",
            "A interface não carregou.",
            "O servidor respondeu, mas a página falhou ao abrir. Tente novamente.",
        )

    # --------------------------------------------------------------- ações
    def retry(self) -> None:
        self._auto_retries = 1
        self._set_connect_state("checking", "Procurando o servidor…")
        self._start_health_check()

    def refresh(self) -> None:
        if self._web_loaded and self._stack.currentWidget() is self._view:
            self._view.reload()
        else:
            self.retry()

    def open_in_browser(self) -> None:
        QDesktopServices.openUrl(QUrl(f"{BASE_URL}/"))
        self.statusBar().showMessage("Abrindo no navegador…", 3000)

    def copy_server_command(self) -> None:
        command = (
            f'cd /d "{PROJECT_ROOT}" && '
            'backend\\.venv\\Scripts\\python.exe backend\\main.py'
        )
        QApplication.clipboard().setText(command)
        self.statusBar().showMessage("Comando copiado para a área de transferência.", 4000)
        self._status_label.setText("Comando copiado. Cole no Prompt de Comando.")
        self._status_label.setProperty("state", "online")
        self._status_label.style().unpolish(self._status_label)
        self._status_label.style().polish(self._status_label)

    def open_manual(self) -> None:
        for cand in (
            PROJECT_ROOT / "LEIA-ME_INSTALACAO.html",
            PROJECT_ROOT / "docs" / "GUIA_INSTALACAO.html",
        ):
            if cand.exists():
                QDesktopServices.openUrl(QUrl.fromLocalFile(str(cand)))
                return
        QMessageBox.information(
            self,
            "Manual indisponível",
            "Nenhum guia de instalação foi encontrado no projeto.",
        )

    def _sdk_dir(self) -> Path:
        env = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
        if env and Path(env).exists():
            return Path(env)
        return Path(os.environ.get("LOCALAPPDATA", "")) / "Android" / "Sdk"

    def open_emulator(self) -> None:
        sdk = self._sdk_dir()
        emu = sdk / "emulator" / ("emulator.exe" if os.name == "nt" else "emulator")
        if not emu.exists():
            QMessageBox.warning(
                self,
                "Emulador não encontrado",
                f"Não foi encontrado em:\n{emu}\n\nExecute INSTALAR.bat e marque a Etapa 7 (Emulador Android).",
            )
            return
        avd_name = "HeroJuvicks_API34"
        try:
            avd_dir = Path.home() / ".android" / "avd" / f"{avd_name}.avd"
            if not avd_dir.exists():
                out = subprocess.check_output([str(emu), "-list-avds"], text=True, stderr=subprocess.DEVNULL)
                avds = [ln.strip() for ln in out.splitlines() if ln.strip()]
                if not avds:
                    QMessageBox.warning(self, "Nenhum AVD", "Nenhum dispositivo virtual (AVD) criado.")
                    return
                avd_name = avds[0]
            subprocess.Popen(
                [str(emu), "-avd", avd_name, "-gpu", "auto", "-no-boot-anim"],
                cwd=str(PROJECT_ROOT),
            )
            if self._tray is not None:
                self._tray.showMessage(APP_NAME, f"Iniciando emulador {avd_name}...", QSystemTrayIcon.MessageIcon.Information, 3000)
            self.statusBar().showMessage(f"Iniciando emulador {avd_name}…", 4000)
        except Exception as exc:
            QMessageBox.warning(self, "Erro ao abrir emulador", str(exc))

    def test_apk_emulator(self) -> None:
        bat = PROJECT_ROOT / "setup" / "scripts" / "TESTE_APK_EMULADOR.bat"
        if not bat.exists():
            QMessageBox.warning(self, "Script ausente", f"Não encontrado: {bat}")
            return
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.Popen(["cmd.exe", "/c", str(bat), "--silent"], cwd=str(PROJECT_ROOT), creationflags=flags)
        if self._tray is not None:
            self._tray.showMessage(APP_NAME, "Iniciando emulador e instalando o APK mais recente...", QSystemTrayIcon.MessageIcon.Information, 3500)
        self.statusBar().showMessage("Testando APK mais recente no emulador…", 4000)

    def close_emulator(self) -> None:
        sdk = self._sdk_dir()
        adb = sdk / "platform-tools" / ("adb.exe" if os.name == "nt" else "adb")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if adb.exists():
            try:
                subprocess.run([str(adb), "emu", "kill"], timeout=5, creationflags=flags, capture_output=True)
            except Exception:
                pass
        if os.name == "nt":
            for proc_name in ("qemu-system-x86_64.exe", "emulator.exe", "crashpad_handler.exe"):
                try:
                    subprocess.run(["taskkill", "/F", "/T", "/IM", proc_name], timeout=5, creationflags=flags, capture_output=True)
                except Exception:
                    pass
        if self._tray is not None:
            self._tray.showMessage(APP_NAME, "Emulador Android encerrado.", QSystemTrayIcon.MessageIcon.Information, 2500)
        self.statusBar().showMessage("Emulador Android encerrado.", 3000)

    def open_apks_folder(self) -> None:
        folder = PROJECT_ROOT / "APKpronto"
        folder.mkdir(parents=True, exist_ok=True)
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(folder)))

    def open_installer(self) -> None:
        bat = PROJECT_ROOT / "INSTALAR.bat"
        if bat.exists():
            subprocess.Popen(["cmd.exe", "/c", str(bat)], cwd=str(PROJECT_ROOT))

    def open_devtools(self) -> None:
        if self._devtools is None:
            self._devtools = QWebEngineView()
            self._devtools.setWindowTitle("DevTools — HeroJuvicks Studio")
            self._devtools.resize(1000, 680)
            self._devtools.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose, False)
            self._view.page().setDevToolsPage(self._devtools.page())
        self._devtools.show()
        self._devtools.raise_()
        self._devtools.activateWindow()

    def toggle_fullscreen(self) -> None:
        if self.isFullScreen():
            self.menuBar().show()
            self.statusBar().show()
            self.showNormal()
        else:
            self.menuBar().hide()
            self.statusBar().hide()
            self.showFullScreen()

    def show_about(self) -> None:
        QMessageBox.about(
            self,
            f"Sobre o {APP_NAME}",
            (
                f"<h3 style='color:#74d9a0'>{APP_NAME}</h3>"
                f"<p>Janela desktop em PyQt6 para a interface web do estúdio.</p>"
                f"<p><b>Versão da janela:</b> {APP_VERSION}<br>"
                f"<b>Backend:</b> {BASE_URL}<br>"
                f"<b>Projeto:</b> {PROJECT_ROOT}</p>"
                "<p style='color:#68778a'>O launcher inicia o backend quando necessário. "
                "A janela apenas se conecta a ele e não o encerra.</p>"
                "<p style='color:#68778a'>Ao fechar ou iniciar, a janela fica na bandeja "
                "do sistema. Clique no ícone para abrir; use <b>Sair</b> no menu para encerrar.</p>"
            ),
        )

    def is_web_loaded(self) -> bool:
        return self._web_loaded

    def current_url(self) -> str:
        return self._view.url().toString()

    # -------------------------------------------------------------- download
    def _on_download_requested(self, item: QWebEngineDownloadRequest) -> None:
        suggested = item.downloadFileName() or "app.apk"
        downloads = Path.home() / "Downloads"
        base_dir = downloads if downloads.exists() else Path.home()
        default_path = base_dir / suggested

        path, _ = QFileDialog.getSaveFileName(
            self,
            "Salvar APK",
            str(default_path),
            "Aplicativo Android (*.apk);;Todos os arquivos (*.*)",
        )
        if not path:
            item.cancel()
            self.statusBar().showMessage("Download cancelado.", 4000)
            return

        if not Path(path).suffix:
            path += ".apk"

        destination = Path(path)
        item.setDownloadDirectory(str(destination.parent))
        item.setDownloadFileName(destination.name)
        item.stateChanged.connect(
            lambda *_: self._on_download_state(item, destination)
        )
        item.accept()
        self.statusBar().showMessage(f"Baixando para {destination}…", 6000)

    def _on_download_state(
        self, item: QWebEngineDownloadRequest, destination: Path
    ) -> None:
        state = item.state()
        if state == QWebEngineDownloadRequest.DownloadState.DownloadCompleted:
            self.statusBar().showMessage(f"Download concluído: {destination}", 8000)
            QMessageBox.information(
                self,
                "Download concluído",
                f"Arquivo salvo em:\n{destination}",
            )
        elif state == QWebEngineDownloadRequest.DownloadState.DownloadInterrupted:
            reason = item.interruptReasonString() or "motivo desconhecido"
            self.statusBar().showMessage(f"Download interrompido: {reason}", 8000)
            QMessageBox.warning(
                self,
                "Download interrompido",
                f"Não foi possível concluir o download.\n\nMotivo: {reason}",
            )

    # --------------------------------------------------------------- janela
    def _restore_geometry(self) -> None:
        geometry = self._settings.value("geometry")
        if geometry is not None and self.restoreGeometry(geometry):
            return

        screen = QApplication.primaryScreen()
        if screen is None:
            self.resize(1320, 840)
            return
        area = screen.availableGeometry()
        width = min(1360, int(area.width() * 0.88))
        height = min(880, int(area.height() * 0.88))
        self.resize(width, height)
        self.move(
            area.x() + (area.width() - width) // 2,
            area.y() + (area.height() - height) // 2,
        )

    def showEvent(self, event) -> None:  # type: ignore[override]
        super().showEvent(event)
        if not self._dark_titlebar_applied:
            _enable_dark_titlebar(self)
            self._dark_titlebar_applied = True

    def changeEvent(self, event: QEvent) -> None:  # type: ignore[override]
        if event.type() == QEvent.Type.WindowStateChange:
            self._fullscreen_action.setText(
                "Sair da tela cheia" if self.isFullScreen() else "Tela cheia"
            )
        super().changeEvent(event)

    def closeEvent(self, event) -> None:  # type: ignore[override]
        self._settings.setValue("geometry", self.saveGeometry())

        if self._tray is not None and not self._really_quit:
            event.ignore()
            self.hide()
            self._notify_close_to_tray()
            return

        self._poll_timer.stop()
        self._retry_timer.stop()
        if self._health_reply is not None:
            self._health_reply.abort()
            self._health_reply = None
        if self._tray is not None:
            self._tray.hide()
        super().closeEvent(event)


# ---------------------------------------------------------------------------
# Entrada
# ---------------------------------------------------------------------------
def main() -> int:
    global BASE_URL

    parser = argparse.ArgumentParser(
        description="Janela desktop do HeroJuvicks Studio (não inicia o backend)."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("WEBTOAPK_URL", DEFAULT_URL),
        help="URL base do backend (padrão: http://127.0.0.1:7777)",
    )
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Abre a janela e fecha sozinho após alguns segundos (diagnóstico).",
    )
    parser.add_argument(
        "--tray",
        action="store_true",
        help="Inicia minimizado, apenas com o ícone na bandeja do sistema.",
    )
    args, qt_args = parser.parse_known_args()

    BASE_URL = (args.url or DEFAULT_URL).rstrip("/")

    if args.smoke_test:
        os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--disable-gpu")

    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts, True)
    app = QApplication([sys.argv[0], *qt_args])
    app.setApplicationName(APP_NAME)
    app.setApplicationDisplayName(APP_NAME)
    app.setOrganizationName("HeroJuvicks")
    app.setApplicationVersion(APP_VERSION)
    app.setStyle("Fusion")
    app.setPalette(_dark_palette())
    app.setStyleSheet(APP_QSS)
    app.setWindowIcon(_app_icon())

    if not WEBENGINE_OK:
        QMessageBox.critical(
            None,
            "PyQt6-WebEngine não encontrado",
            (
                "A janela precisa do pacote PyQt6-WebEngine.\n\n"
                f"Detalhe técnico: {WEBENGINE_ERROR}\n\n"
                "Instale com:\n"
                r".venv\Scripts\python.exe -m pip install PyQt6 PyQt6-WebEngine"
            ),
        )
        return 1

    window = MainWindow()

    if window.has_tray():
        app.setQuitOnLastWindowClosed(False)

    if args.tray and not args.smoke_test and window.has_tray():
        window.start_in_tray()
    else:
        window.show()

    if args.smoke_test:
        def finish_smoke_test() -> None:
            print(
                "SMOKE_TEST_OK"
                f" web_loaded={window.is_web_loaded()}"
                f" url={window.current_url()}",
                flush=True,
            )
            app.quit()

        QTimer.singleShot(6000, finish_smoke_test)

    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
