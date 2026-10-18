import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminScreen } from './admin/AdminScreen.js';
import './index.css';
import { DisplayScreen } from './screens/DisplayScreen.js';
import { OperatorScreen } from './screens/OperatorScreen.js';

/** Court screens by path; everything else (/, /admin) is the admin. No router needed. */
function App() {
  const court = /^\/court\/(\d+)\/(operator|display)\/?$/.exec(window.location.pathname);
  if (court) {
    const courtNumber = Number(court[1]);
    return court[2] === 'operator' ? (
      <OperatorScreen courtNumber={courtNumber} />
    ) : (
      <DisplayScreen courtNumber={courtNumber} />
    );
  }
  // The admin is the home page; /admin stays valid for existing links and bookmarks.
  return <AdminScreen />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
