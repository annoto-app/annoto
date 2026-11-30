import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ViewShell } from './ViewShell';

describe('ViewShell', () => {
  it('renders a labelled main with a topbar (crumb + title + actions) and scrolled children', () => {
    render(
      <ViewShell
        label="Object"
        crumb={<span>Project</span>}
        title="Q3 Launch"
        actions={<button type="button">Star</button>}
        doc
      >
        <p>body</p>
      </ViewShell>,
    );
    const main = screen.getByRole('main', { name: 'Object' });
    expect(main).toBeInTheDocument();
    expect(main.querySelector('.app-topbar')).toBeInTheDocument();
    expect(screen.getByText('Project')).toBeInTheDocument();
    expect(screen.getByText('Q3 Launch')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Star' })).toBeInTheDocument();
    expect(main.querySelector('.app-doc')).toBeInTheDocument();
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('omits the doc wrapper when doc is false', () => {
    render(<ViewShell label="Calendar"><p>grid</p></ViewShell>);
    const main = screen.getByRole('main', { name: 'Calendar' });
    expect(main.querySelector('.app-doc')).toBeNull();
    expect(main.querySelector('.app-scroll')).toBeInTheDocument();
  });
});
