import './styles/desktop.css';
import { bootDesktop } from './desktop/shell';

function boot(): void {
  const root = document.getElementById('desktop-root');
  if (!root) throw new Error('Missing #desktop-root');
  bootDesktop(root);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
