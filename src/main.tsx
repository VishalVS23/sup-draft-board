import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { PresenterView } from './components/PresenterView';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* "?present" in the address = the presenter window (opened by the Present button). */}
    {new URLSearchParams(location.search).has('present') ? <PresenterView /> : <App />}
  </StrictMode>,
);
