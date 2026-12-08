import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/Toast';
import PublicPortal from './pages/PublicPortal';
import AdminConsole from './pages/admin/AdminConsole';

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PublicPortal />} />
          <Route path="/borrow" element={<PublicPortal />} />
          <Route path="/return" element={<PublicPortal />} />
          <Route path="/item/:code" element={<PublicPortal />} />
          <Route path="/admin/*" element={<AdminConsole />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
