import { buildPopoutUrl, resolvePopoutRestoreMode, resolveSideTab, resolveVisibleScreens } from '../sync/layout-mode.js';

export class LayoutManager {
  constructor({
    workspaceEl,
    spiralScreenEl,
    dspScreenEl,
    layoutControlsEl,
    popoutControlsEl,
    tabBarEl,
    sideTabBarEl = null,
    btnOpenPopout,
    popoutHintEl,
    btnClosePopout,
    windowRole,
    state,
    onLayoutChange,
    onVisibilityChange,
  }) {
    this.workspaceEl = workspaceEl;
    this.spiralScreenEl = spiralScreenEl;
    this.dspScreenEl = dspScreenEl;
    this.layoutControlsEl = layoutControlsEl;
    this.popoutControlsEl = popoutControlsEl;
    this.tabBarEl = tabBarEl;
    this.sideTabBarEl = sideTabBarEl;
    this.btnOpenPopout = btnOpenPopout;
    this.popoutHintEl = popoutHintEl;
    this.btnClosePopout = btnClosePopout;
    this.windowRole = windowRole;
    this.state = state;
    this.onLayoutChange = onLayoutChange;
    this.onVisibilityChange = onVisibilityChange;

    this.popoutWindow = null;
    this._popoutWatchTimer = null;
    this.peerConnected = false;
    this.previousModeBeforePopout = resolvePopoutRestoreMode(
      state.layout.mode === 'popout' ? 'split' : state.layout.mode,
    );
    this.modeButtons = [...(layoutControlsEl?.querySelectorAll('[data-layout-mode]') ?? [])];
    this.tabButtons = [...(tabBarEl?.querySelectorAll('[data-tab-target]') ?? [])];
    this.sideTabButtons = [...(sideTabBarEl?.querySelectorAll('[data-side-tab]') ?? [])];
    this.sidePanes = [...(dspScreenEl?.querySelectorAll('[data-side-pane]') ?? [])];

    this._bindEvents();
    this.apply();
  }

  _bindEvents() {
    for (const btn of this.modeButtons) {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.layoutMode;
        if (!nextMode || nextMode === this.state.layout.mode) {
          if (nextMode === 'popout') {
            this.openPopout();
          }
          return;
        }
        if (nextMode === 'popout') {
          this.previousModeBeforePopout = resolvePopoutRestoreMode(this.state.layout.mode);
        } else {
          this._clearPopoutWatcher();
          this.previousModeBeforePopout = resolvePopoutRestoreMode(nextMode);
        }
        this.state.layout.mode = nextMode;
        this.apply();
        this.onLayoutChange?.(this.state);
        if (nextMode === 'popout') {
          this.openPopout();
        }
      });
    }

    for (const btn of this.tabButtons) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tabTarget;
        if (!target || target === this.state.layout.activeTab) {
          return;
        }
        this.state.layout.activeTab = target;
        this.apply();
        this.onLayoutChange?.(this.state);
      });
    }

    for (const btn of this.sideTabButtons) {
      btn.addEventListener('click', () => {
        const nextSideTab = btn.dataset.sideTab;
        if (nextSideTab) {
          this.setSideTab(nextSideTab, { emit: true });
        }
      });
    }

    this.btnOpenPopout?.addEventListener('click', () => {
      this.openPopout();
    });

    this.btnClosePopout?.addEventListener('click', () => {
      window.close();
    });
  }

  setSideTab(tabName, { emit = true, revealSide = false } = {}) {
    const resolvedTab = resolveSideTab(tabName);
    let changed = this.state.layout.sideTab !== resolvedTab;
    this.state.layout.sideTab = resolvedTab;

    if (revealSide && !this.windowRole.isPopout) {
      if (this.state.layout.mode === 'tabs' && this.state.layout.activeTab !== 'dsp') {
        this.state.layout.activeTab = 'dsp';
        changed = true;
      } else if (this.state.layout.mode === 'popout') {
        this.state.layout.mode = 'split';
        changed = true;
      }
    }

    this.apply();
    if (emit && changed) {
      this.onLayoutChange?.(this.state);
    }
  }

  getPreviousModeBeforePopout() {
    return resolvePopoutRestoreMode(this.previousModeBeforePopout);
  }

  _clearPopoutWatcher() {
    if (this._popoutWatchTimer !== null) {
      clearInterval(this._popoutWatchTimer);
      this._popoutWatchTimer = null;
    }
  }

  _startPopoutWatcher() {
    this._clearPopoutWatcher();
    if (typeof setInterval !== 'function') {
      return;
    }
    this._popoutWatchTimer = setInterval(() => {
      if (this.popoutWindow && this.popoutWindow.closed) {
        this.handlePopoutClosed();
      }
    }, 500);
  }

  handlePopoutClosed() {
    this._clearPopoutWatcher();
    this.popoutWindow = null;
    this.peerConnected = false;

    if (!this.windowRole.isPopout && this.state.layout.mode === 'popout') {
      this.state.layout.mode = this.getPreviousModeBeforePopout();
      this.setPopoutHint('');
      this.apply();
      this.onLayoutChange?.(this.state);
    } else if (!this.windowRole.isPopout) {
      this.setPopoutHint('');
    }
  }

  openPopout() {
    if (this.windowRole.isPopout) {
      return null;
    }
    const url = buildPopoutUrl('dsp');
    const popup = window.open(
      url,
      'helixear-dsp-popout',
      'width=780,height=860,resizable=yes,scrollbars=yes',
    );
    if (!popup) {
      this.setPopoutHint('Pop-up blockiert — bitte Pop-ups für diese Seite erlauben.');
      return null;
    }
    this.popoutWindow = popup;
    popup.focus?.();
    this.setPopoutHint('Pop-out geöffnet — synchronisiere…');
    this._startPopoutWatcher();
    return popup;
  }

  setPopoutHint(text) {
    if (this.popoutHintEl) {
      this.popoutHintEl.textContent = text;
      this.popoutHintEl.hidden = !text;
    }
  }

  setPeerConnected(connected) {
    this.peerConnected = Boolean(connected);
    if (this.windowRole.isPopout) {
      return;
    }
    if (this.state.layout.mode === 'popout') {
      this.setPopoutHint(
        this.peerConnected
          ? 'DSP-Fenster verbunden'
          : 'DSP-Fenster getrennt — erneut öffnen?',
      );
    } else if (this.peerConnected) {
      this.setPopoutHint('Zweites Fenster aktiv');
    } else {
      this.setPopoutHint('');
    }
  }

  syncFromState(nextState) {
    this.state = nextState;
    if (this.state.layout.mode !== 'popout') {
      this._clearPopoutWatcher();
      this.previousModeBeforePopout = resolvePopoutRestoreMode(this.state.layout.mode);
    }
    this.apply();
  }

  apply() {
    const resolved = resolveVisibleScreens({
      layoutMode: this.state.layout.mode,
      activeTab: this.state.layout.activeTab,
      windowRole: this.windowRole,
    });

    if (this.workspaceEl) {
      this.workspaceEl.dataset.layout = resolved.workspaceMode;
    }
    if (this.spiralScreenEl) {
      this.spiralScreenEl.hidden = !resolved.showSpiral;
    }
    if (this.dspScreenEl) {
      this.dspScreenEl.hidden = !resolved.showDsp;
    }

    if (this.layoutControlsEl) {
      this.layoutControlsEl.hidden = this.windowRole.isPopout;
    }
    if (this.popoutControlsEl) {
      this.popoutControlsEl.hidden = !this.windowRole.isPopout;
    }
    if (this.tabBarEl) {
      this.tabBarEl.hidden = this.windowRole.isPopout || this.state.layout.mode !== 'tabs';
    }
    if (this.btnOpenPopout) {
      this.btnOpenPopout.hidden = this.windowRole.isPopout || this.state.layout.mode !== 'popout';
    }

    for (const btn of this.modeButtons) {
      const active = btn.dataset.layoutMode === this.state.layout.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    for (const btn of this.tabButtons) {
      const active = btn.dataset.tabTarget === this.state.layout.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    const activeSideTab = resolveSideTab(this.state.layout.sideTab);
    for (const btn of this.sideTabButtons) {
      const active = btn.dataset.sideTab === activeSideTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    for (const pane of this.sidePanes) {
      pane.hidden = pane.dataset.sidePane !== activeSideTab;
    }

    if (!this.windowRole.isPopout && this.state.layout.mode !== 'popout' && !this.peerConnected) {
      this.setPopoutHint('');
    }

    this.onVisibilityChange?.(resolved);
  }
}
