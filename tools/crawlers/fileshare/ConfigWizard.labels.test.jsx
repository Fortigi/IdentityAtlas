// @vitest-environment jsdom
// Every field of the file-share wizard is found by its visible label, so a field
// whose label is not tied to its control (no name for a screen reader) fails here.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import ConfigWizard, { SharesStep } from './ConfigWizard.jsx';

describe('File share wizard field labels', () => {
  it('names every server field, with its hint as the description', () => {
    renderWithProviders(
      <ConfigWizard onComplete={() => {}} onCancel={() => {}} isEdit
        initialConfig={{ id: 4, displayName: 'Lab FS', host: 'fs01.corp.local' }} authFetch={() => new Promise(() => {})} />,
    );
    expect(screen.getByLabelText('Crawler Name')).toHaveValue('Lab FS');
    expect(screen.getByLabelText('File server')).toHaveValue('fs01.corp.local');
    expect(screen.getByLabelText('Active Directory (optional)'))
      .toHaveAccessibleDescription('Blank = DC=corp,DC=local, from the host name');
    expect(screen.getByLabelText('System name (optional)')).toHaveAttribute('placeholder', 'FS01');
  });

  it('names every share field', () => {
    const noop = () => {};
    const fields = {
      includeShares: 'Finance', setIncludeShares: noop, excludeShares: 'NETLOGON', setExcludeShares: noop,
      includeHiddenShares: false, setIncludeHiddenShares: noop, maxDepth: 3, setMaxDepth: noop,
      maxFolders: 100, setMaxFolders: noop, excludeTrusteeSids: 'nope', setExcludeTrusteeSids: noop,
    };
    renderWithProviders(<SharesStep fields={fields} onBack={noop} onNext={noop} nextDisabled />);
    expect(screen.getByLabelText('Only these shares (optional)')).toHaveValue('Finance');
    expect(screen.getByLabelText('Skip these shares (optional)')).toHaveValue('NETLOGON');
    expect(screen.getByLabelText('Folder depth')).toHaveValue(3);
    expect(screen.getByLabelText('Folder limit')).toHaveValue(100);
    expect(screen.getByLabelText('Ignore these accounts (SIDs) (optional)'))
      .toHaveAccessibleDescription('One SID per line, like S-1-5-21-…-1105');
    expect(screen.getByRole('checkbox', { name: /Include hidden shares/ })).not.toBeChecked();
  });
});
