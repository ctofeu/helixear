export function parseWindowRole(searchString = '') {
  const params = new URLSearchParams(searchString);
  const isPopout = params.get('popout') === '1';
  const rawScreen = params.get('screen');

  if (isPopout && (rawScreen === 'spiral' || rawScreen === 'dsp')) {
    return { isPopout: true, screen: rawScreen };
  }

  return { isPopout: false, screen: 'both' };
}

export function buildPopoutUrl(screen = 'dsp') {
  const safeScreen = screen === 'spiral' ? 'spiral' : 'dsp';
  return `./?screen=${safeScreen}&popout=1`;
}

export function resolveSideTab(sideTab = 'dsp') {
  if (sideTab === 'training' || sideTab === 'tuning') {
    return sideTab;
  }
  return 'dsp';
}

export function resolvePopoutRestoreMode(previousMode = 'split') {
  if (previousMode === 'tabs') {
    return 'tabs';
  }
  return 'split';
}

export function resolveVisibleScreens({
  layoutMode = 'split',
  activeTab = 'spiral',
  windowRole = { isPopout: false, screen: 'both' },
} = {}) {
  if (windowRole?.isPopout) {
    return {
      showSpiral: windowRole.screen === 'spiral',
      showDsp: windowRole.screen === 'dsp',
      columns: 1,
      workspaceMode: 'single',
    };
  }

  if (layoutMode === 'tabs') {
    const showDsp = activeTab === 'dsp';
    return {
      showSpiral: !showDsp,
      showDsp,
      columns: 1,
      workspaceMode: 'tabs',
    };
  }

  if (layoutMode === 'popout') {
    return {
      showSpiral: true,
      showDsp: false,
      columns: 1,
      workspaceMode: 'popout',
    };
  }

  return {
    showSpiral: true,
    showDsp: true,
    columns: 2,
    workspaceMode: 'split',
  };
}
