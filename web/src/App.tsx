import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth';
import { Layout, RequireAuth } from './components/Layout';
import { Forgot, Login, Reset, Signup, Verify } from './pages/AuthPages';
import { Host, Play } from './pages/Game';
import { MyHistory, QuizHistory, SessionDetail } from './pages/History';
import { Home } from './pages/Home';
import { Profile } from './pages/Profile';
import { QuizEditor } from './pages/QuizEditor';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/verify" element={<Verify />} />
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/reset" element={<Reset />} />
            {/* QR codes point to /join/:pin; unauthenticated users are sent through signup and brought back */}
            <Route element={<RequireAuth />}>
              <Route path="/join/:pin" element={<Play />} />
              <Route path="/host" element={<Host />} />
              <Route path="/host/:pin" element={<Host />} />
              <Route path="/quizzes/new" element={<QuizEditor />} />
              <Route path="/quizzes/:id/edit" element={<QuizEditor />} />
              <Route path="/quizzes/:id/history" element={<QuizHistory />} />
              <Route path="/sessions/:id" element={<SessionDetail />} />
              <Route path="/history" element={<MyHistory />} />
              <Route path="/profile" element={<Profile />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
