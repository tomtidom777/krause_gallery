import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Gallery share links are /g/<token> (so the server can render that
// gallery's own link-preview tags, see server/lib/pageMeta.js), but the app
// itself routes by hash -- turn it into /#gallery/<token> before rendering,
// without a reload.
const shareMatch = window.location.pathname.match(/^\/g\/([A-Za-z0-9-]+)\/?$/);
if (shareMatch) {
  window.history.replaceState(null, '', `/#gallery/${shareMatch[1]}`);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
