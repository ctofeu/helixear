export class HelixFullscreenController {
  constructor({ targetEl, exitBtnEl = null, onChange = null } = {}) {
    this.targetEl = targetEl;
    this.exitBtnEl = exitBtnEl;
    this.onChange = onChange;

    this._active = false;
    this._pushedHistory = false;
    this._ignoringPopstate = false;
    this._exiting = false;

    this._onKeyDown = (event) => {
      if (!this._active || event.code !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.exit();
    };

    this._onPopState = () => {
      if (this._ignoringPopstate) {
        this._ignoringPopstate = false;
        return;
      }
      if (this._active) {
        this.exit({ fromPopstate: true });
      }
    };

    this._onFullscreenChange = () => {
      if (this._active && !document.fullscreenElement && !this._exiting) {
        this.exit({ fromNativeExit: true });
      }
    };

    this._onExitClick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.exit();
    };

    window.addEventListener('keydown', this._onKeyDown, true);
    window.addEventListener('popstate', this._onPopState);
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    this.exitBtnEl?.addEventListener('click', this._onExitClick);
  }

  get isActive() {
    return this._active;
  }

  enter() {
    if (this._active) {
      return;
    }
    this._active = true;
    document.body.classList.add('is-helix-fullscreen');
    if (this.exitBtnEl) {
      this.exitBtnEl.hidden = false;
    }

    try {
      window.history.pushState({ ...(window.history.state || {}), helixFullscreen: true }, '');
      this._pushedHistory = true;
    } catch {
      this._pushedHistory = false;
    }

    const requestTarget = this.targetEl ?? document.documentElement;
    if (requestTarget && typeof requestTarget.requestFullscreen === 'function') {
      try {
        const res = requestTarget.requestFullscreen({ navigationUI: 'hide' });
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // CSS-Vollbild greift als Fallback (z. B. iOS Safari)
          });
        }
      } catch {
        // CSS-Vollbild bleibt aktiv
      }
    }

    this.onChange?.(true);
  }

  exit({ fromPopstate = false, fromNativeExit = false } = {}) {
    if (!this._active || this._exiting) {
      return;
    }
    this._exiting = true;
    this._active = false;

    document.body.classList.remove('is-helix-fullscreen');
    if (this.exitBtnEl) {
      this.exitBtnEl.hidden = true;
    }

    if (!fromNativeExit && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try {
        const res = document.exitFullscreen();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignorieren
      }
    }

    if (this._pushedHistory) {
      this._pushedHistory = false;
      if (!fromPopstate) {
        this._ignoringPopstate = true;
        try {
          window.history.back();
        } catch {
          this._ignoringPopstate = false;
        }
      }
    }

    this._exiting = false;
    this.onChange?.(false);
  }

  toggle() {
    if (this._active) {
      this.exit();
    } else {
      this.enter();
    }
  }

  destroy() {
    if (this._active) {
      this.exit({ fromPopstate: true });
    }
    window.removeEventListener('keydown', this._onKeyDown, true);
    window.removeEventListener('popstate', this._onPopState);
    document.removeEventListener('fullscreenchange', this._onFullscreenChange);
    this.exitBtnEl?.removeEventListener('click', this._onExitClick);
  }
}
