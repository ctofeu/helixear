import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPopoutUrl,
  parseWindowRole,
  resolvePopoutRestoreMode,
  resolveSideTab,
  resolveVisibleScreens,
} from '../public/src/sync/layout-mode.js';

test('parseWindowRole erkennt Pop-out-Fensterrollen korrekt', () => {
  assert.deepEqual(parseWindowRole(''), { isPopout: false, screen: 'both' });
  assert.deepEqual(parseWindowRole('?screen=dsp&popout=1'), { isPopout: true, screen: 'dsp' });
  assert.deepEqual(parseWindowRole('?screen=spiral&popout=1'), { isPopout: true, screen: 'spiral' });
  assert.deepEqual(parseWindowRole('?screen=unknown&popout=1'), { isPopout: false, screen: 'both' });
  assert.deepEqual(parseWindowRole('?screen=dsp'), { isPopout: false, screen: 'both' });
});

test('buildPopoutUrl erzeugt relative URLs für GitHub Pages und lokal', () => {
  assert.equal(buildPopoutUrl('dsp'), './?screen=dsp&popout=1');
  assert.equal(buildPopoutUrl('spiral'), './?screen=spiral&popout=1');
  assert.equal(buildPopoutUrl('other'), './?screen=dsp&popout=1');
});

test('resolveVisibleScreens berechnet Sichtbarkeit für Split, Tabs, Pop-out und Kindfenster', () => {
  assert.deepEqual(resolveVisibleScreens({ layoutMode: 'split', activeTab: 'spiral' }), {
    showSpiral: true,
    showDsp: true,
    columns: 2,
    workspaceMode: 'split',
  });

  assert.deepEqual(resolveVisibleScreens({ layoutMode: 'tabs', activeTab: 'spiral' }), {
    showSpiral: true,
    showDsp: false,
    columns: 1,
    workspaceMode: 'tabs',
  });

  assert.deepEqual(resolveVisibleScreens({ layoutMode: 'tabs', activeTab: 'dsp' }), {
    showSpiral: false,
    showDsp: true,
    columns: 1,
    workspaceMode: 'tabs',
  });

  assert.deepEqual(resolveVisibleScreens({ layoutMode: 'popout', activeTab: 'dsp' }), {
    showSpiral: true,
    showDsp: false,
    columns: 1,
    workspaceMode: 'popout',
  });

  assert.deepEqual(
    resolveVisibleScreens({
      layoutMode: 'split',
      activeTab: 'spiral',
      windowRole: { isPopout: true, screen: 'dsp' },
    }),
    {
      showSpiral: false,
      showDsp: true,
      columns: 1,
      workspaceMode: 'single',
    },
  );
});

test('resolveSideTab validiert Seitenpanel-Tabs mit Fallback auf dsp', () => {
  assert.equal(resolveSideTab('dsp'), 'dsp');
  assert.equal(resolveSideTab('training'), 'training');
  assert.equal(resolveSideTab('tuning'), 'tuning');
  assert.equal(resolveSideTab('invalid'), 'dsp');
  assert.equal(resolveSideTab(undefined), 'dsp');
});

test('resolvePopoutRestoreMode stellt split oder tabs nach Pop-out wieder her', () => {
  assert.equal(resolvePopoutRestoreMode('split'), 'split');
  assert.equal(resolvePopoutRestoreMode('tabs'), 'tabs');
  assert.equal(resolvePopoutRestoreMode('popout'), 'split');
  assert.equal(resolvePopoutRestoreMode(undefined), 'split');
});
