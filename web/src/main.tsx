import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// StrictMode is intentionally not used: game sockets and single-use email tokens must not run effects twice in dev.
createRoot(document.getElementById('root')!).render(<App />);
