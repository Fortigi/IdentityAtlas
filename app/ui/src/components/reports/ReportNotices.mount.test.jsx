// @vitest-environment jsdom
//
// Report notices: drawn above the table, styled by the notice's own severity.

import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import ReportNotices from '@ui/components/reports/ReportNotices';

describe('ReportNotices', () => {
  it('renders nothing when there are no notices', () => {
    const { container: empty } = renderWithProviders(<ReportNotices notices={[]} />);
    expect(empty).toBeEmptyDOMElement();
  });

  it('renders nothing when notices is missing', () => {
    const { container } = renderWithProviders(<ReportNotices />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders every notice in order inside a status region', () => {
    renderWithProviders(<ReportNotices notices={[
      { severity: 'info', text: 'Computed from the crawl of 1 Sep.' },
      { severity: 'warning', text: 'Sign-in activity was never measured.' },
    ]} />);
    const region = screen.getByRole('status');
    const paragraphs = region.querySelectorAll('p');
    expect([...paragraphs].map((p) => p.textContent)).toEqual([
      'Computed from the crawl of 1 Sep.',
      'Sign-in activity was never measured.',
    ]);
  });

  // Since #1900 the severity picks a `components/ui/Notice` variant, so the
  // colours are the warning / info status tokens rather than palette classes.
  // The discrimination is what matters: a warning must not read as a note.
  it('styles a warning amber and an info notice blue', () => {
    renderWithProviders(<ReportNotices notices={[
      { severity: 'warning', text: 'Stale data' },
      { severity: 'info', text: 'Just so you know' },
    ]} />);
    const warning = screen.getByText('Stale data');
    const info = screen.getByText('Just so you know');
    expect(warning).toHaveClass('bg-warning/10', 'text-warning', 'border-warning/30');
    expect(warning).not.toHaveClass('bg-info/10');
    expect(info).toHaveClass('bg-info/10', 'text-info', 'border-info/30');
    expect(info).not.toHaveClass('bg-warning/10');
  });

  it('falls back to the info style for an unknown or missing severity', () => {
    renderWithProviders(<ReportNotices notices={[
      { severity: 'critical', text: 'Unknown severity' },
      { text: 'No severity' },
    ]} />);
    for (const text of ['Unknown severity', 'No severity']) {
      const el = screen.getByText(text);
      expect(el).toHaveClass('bg-info/10', 'text-info');
      expect(el).not.toHaveClass('bg-warning/10');
      expect(el.className).not.toContain('undefined');
    }
  });

  // A severity the API has never agreed to send must not pick up a colour just
  // because the name happens to match one of Notice's own variants.
  it('does not paint an unagreed severity from its name', () => {
    renderWithProviders(<ReportNotices notices={[{ severity: 'danger', text: 'Not a severity we send' }]} />);
    const el = screen.getByText('Not a severity we send');
    expect(el).toHaveClass('bg-info/10', 'text-info');
    expect(el).not.toHaveClass('bg-danger/10');
  });
});
