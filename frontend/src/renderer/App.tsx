import React, { useState } from 'react';
import Login from './components/Login';
import ListView from './components/ListView';
import './App.css';

const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(null);

  return token ? (
    <ListView token={token} />
  ) : (
    <Login onLogin={setToken} />
  );
};

export default App;
