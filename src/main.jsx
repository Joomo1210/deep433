import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import BlogIndex from './BlogIndex.jsx'
import BlogPost from './BlogPost.jsx'
import AdminNewPost from './AdminNewPost.jsx'
import AdminEditPost from './AdminEditPost.jsx'
import AdminReviewSubmissions from './AdminReviewSubmissions.jsx'
import AdminReviewResults from './AdminReviewResults.jsx'
import CommunityLeaderboard from './CommunityLeaderboard.jsx'
import SubmitTake from './SubmitTake.jsx'
import AdminGate from './AdminGate.jsx'
import LegalPage from './LegalPage.jsx'

function Router() {
  const path = window.location.pathname;
  if (path === '/blog' || path === '/blog/') {
    return <BlogIndex />;
  }
  if (path.startsWith('/blog/')) {
    return <BlogPost />;
  }
  if (path === '/submit' || path === '/submit/') {
    return <SubmitTake />;
  }
  if (path === '/admin/new-post') {
    return <AdminGate><AdminNewPost /></AdminGate>;
  }
  if (path === '/admin/edit-post') {
    return <AdminGate><AdminEditPost /></AdminGate>;
  }
  if (path === '/admin/review-submissions') {
    return <AdminGate><AdminReviewSubmissions /></AdminGate>;
  }
  if (path === '/admin/review-results') {
    return <AdminGate><AdminReviewResults /></AdminGate>;
  }
  if (path === '/leaderboard' || path === '/leaderboard/') {
    return <CommunityLeaderboard />;
  }
  if (path === '/privacy' || path === '/privacy/') {
    return <LegalPage kind="privacy" />;
  }
  if (path === '/terms' || path === '/terms/') {
    return <LegalPage kind="terms" />;
  }
  return <App />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Router />
  </StrictMode>
)
