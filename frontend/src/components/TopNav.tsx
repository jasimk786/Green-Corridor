import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Ambulance, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

const TopNav: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <header className="relative z-40">
      <nav className="flex items-center justify-between p-6 lg:px-12">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 backdrop-blur-sm">
            <Ambulance className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-bold text-green-700">Green Corridor</span>
        </div>

        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" className="text-green-700 hover:bg-white/10">Home</Button>
          </Link>

          {user && user.role === 'admin' && (
            <>
              <Link to="/admin">
                <Button variant="outline" className="text-green-700 hover:bg-white/10">Admin</Button>
              </Link>
             
            </>
          )}

          {user && user.role === 'driver' && (
            <Link to="/driver">
              <Button variant="outline" className="text-green-500 hover:bg-white/10">Driver</Button>
            </Link>
          )}

          {!user ? (
            <>
              <Link to="/login">
                <Button variant="ghost" className="text-green-700 hover:bg-white/10">Login</Button>
              </Link>
              <Link to="/signup">
                <Button className="bg-white text-primary hover:bg-white/90">Register</Button>
              </Link>
            </>
          ) : (
            <Button variant="ghost" onClick={handleLogout} className="text-green-700 hover:bg-white/10">
              Logout
            </Button>
          )}
        </div>
      </nav>
    </header>
  );
};

export default TopNav;
