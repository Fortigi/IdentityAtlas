/**
 * Render smoke test for the file-share wizard. renderToStaticMarkup attaches no
 * event handlers, so this catches import mistakes and the seeding of stored
 * values — wizardLogic.test.js covers the decisions.
 */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import ConfigWizard, { SharesStep } from './ConfigWizard.jsx';
import Summary from './Summary.jsx';
import { makeWizardRenderer } from '../shared/wizardTestKit.js';

const render = makeWizardRenderer(ConfigWizard);

describe('File share ConfigWizard render', () => {
  it('renders the add-mode server step', () => {
    const html = render();
    expect(html).toContain('Add File Shares (SMB) Crawler');
    expect(html).toContain('File server');
    expect(html).toContain('Active Directory');
    expect(html).toContain('value="File shares"');
  });

  it('edit mode seeds the host and shows the directory it derives', () => {
    const html = render({ isEdit: true, initialConfig: { id: 4, displayName: 'Lab FS', host: 'lab-dc-01.lab.identityatlas.io' } });
    expect(html).toContain('Edit File Shares (SMB) Crawler');
    expect(html).toContain('value="lab-dc-01.lab.identityatlas.io"');
    expect(html).toContain('Blank = DC=lab,DC=identityatlas,DC=io');
  });

  it('asks for the directory when the host is an address', () => {
    const html = render({ isEdit: true, initialConfig: { id: 4, displayName: 'Lab FS', host: '10.12.0.157' } });
    expect(html).toContain('Required: the host name does not carry a domain');
  });
});

describe('SharesStep render', () => {
  const fields = {
    includeShares: 'Finance', setIncludeShares: () => {}, excludeShares: 'NETLOGON', setExcludeShares: () => {},
    includeHiddenShares: true, setIncludeHiddenShares: () => {}, maxDepth: 3, setMaxDepth: () => {},
    maxFolders: 100, setMaxFolders: () => {}, excludeTrusteeSids: 'nope', setExcludeTrusteeSids: () => {},
  };

  it('shows the share lists, limits and flags a bad SID list', () => {
    const html = renderToStaticMarkup(h(SharesStep, { fields, onBack: () => {}, onNext: () => {}, nextDisabled: true }));
    expect(html).toContain('Only these shares');
    expect(html).toContain('Include hidden shares');
    expect(html).toContain('value="3"');
    expect(html).toContain('One SID per line');
  });
});

describe('Summary render', () => {
  it('shows server, share scope and the derived directory', () => {
    const html = renderToStaticMarkup(h(Summary, { cfg: { host: 'fs01.corp.local', maxDepth: 2 } })).replaceAll('<!-- -->', '');
    expect(html).toContain('\\\\fs01.corp.local');
    expect(html).toContain('all disk shares; 2 folder level(s)');
    expect(html).toContain('DC=corp,DC=local');
  });

  it('lists the chosen shares and an explicit directory', () => {
    const html = renderToStaticMarkup(h(Summary, { cfg: { host: '10.0.0.1', includeShares: ['A', 'B'], directoryBaseDn: 'DC=x' } })).replaceAll('<!-- -->', '');
    expect(html).toContain('A, B; 4 folder level(s)');
    expect(html).toContain('DC=x');
  });
});
