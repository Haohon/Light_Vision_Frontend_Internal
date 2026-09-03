import { useEffect, useState } from 'react';
import { getNotificationSnapshot, subscribeNotifications } from '../services/notifications';

export default function useNotifications() {
  const [snapshot, setSnapshot] = useState(getNotificationSnapshot);

  useEffect(() => subscribeNotifications(setSnapshot), []);

  return snapshot;
}
