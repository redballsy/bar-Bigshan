import { StrictMode } from 'react'
const redirectPath = sessionStorage.getItem('spa_redirect');
if (redirectPath) {
  sessionStorage.removeItem('spa_redirect');
  window.history.replaceState(null, '', redirectPath);
}
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
