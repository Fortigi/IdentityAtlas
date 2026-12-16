// @vitest-environment jsdom
// The crawler wizards reach the shared UI component library (app/ui/src/
// components/ui/, #1894) through the `@ui/` alias, exactly as they already
// reach WizardShell and MappingRows. A wizard that wants a token-styled button
// imports it rather than hand-writing a colour class.
//
// Type-agnostic by design — it proves the alias and the library, not any one
// crawler — so it lives in shared/ rather than in a crawler's folder.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Button from '@ui/components/ui/Button';
import Badge from '@ui/components/ui/Badge';

describe('shared UI components from a crawler wizard', () => {
  it('mounts Button through @ui/ and renders it on the tokens', async () => {
    const user = userEvent.setup();
    let tested = false;
    renderWithProviders(
      <Button variant="primary" onClick={() => { tested = true; }}>Test connection</Button>,
    );
    const button = screen.getByRole('button', { name: 'Test connection' });
    expect(button).toHaveClass('bg-primary', 'text-white');
    await user.click(button);
    expect(tested).toBe(true);
  });

  it('mounts Badge through @ui/ for a wizard discovery result', () => {
    renderWithProviders(<Badge variant="success">Connected</Badge>);
    expect(screen.getByText('Connected')).toHaveClass('text-success');
  });
});
