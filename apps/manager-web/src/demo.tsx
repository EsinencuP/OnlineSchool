import { createRoot } from 'react-dom/client';
import { ERROR_MESSAGES } from './api/error-messages';
import { App } from './app/App';
import { DemoBar, DemoEntrance } from './demo/Entrance';
import { routes } from './demo/routes';
import { DEMO_ONLY, installDemo } from './demo/server';
import './styles/index.css';
import './demo/demo.css';

ERROR_MESSAGES[DEMO_ONLY] =
  'В демо это действие не выполняется: оно работает в настоящем кабинете.';
installDemo(routes);
createRoot(document.getElementById('root')!).render(
  <App entrance={<DemoEntrance />} above={<DemoBar />} />,
);
