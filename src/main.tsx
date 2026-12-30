import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './store/useGitStore';
import './store/useQueueStore';
import './store/projectPalette';
import './index.css';

const task = new URLSearchParams(location.search).get('rendu');
if (task && window.kromaAPI) void import('./renderWorker').then((m) => m.runRenderWorker(task));
else ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
