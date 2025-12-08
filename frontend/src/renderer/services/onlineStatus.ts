let isOnline = false;

export function setOnlineStatus(status: boolean) {
  isOnline = status;
  // also mirror to localStorage for debugging/inspection
  localStorage.setItem('is_online', status ? 'true' : 'false');
}

export function getOnlineStatus(): boolean {
  return isOnline;
}
