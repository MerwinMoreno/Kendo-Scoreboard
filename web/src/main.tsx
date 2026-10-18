import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminScreen } from './admin/AdminScreen.js';
import './index.css';
import { DisplayScreen } from './screens/DisplayScreen.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { OperatorScreen } from './screens/OperatorScreen.js';

/** Three fixed routes; not worth a router dependency. */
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
  if (/^\/admin\/?$/.test(window.location.pathname)) return <AdminScreen />;
  return <HomeScreen />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
