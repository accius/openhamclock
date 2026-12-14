import { useEffect, useState } from 'react';
import { getPublicServiceState, subscribePublicService } from '../utils/publicServiceEvent.js';

/** Live public-service event settings. Off until the operator turns it on. */
export function usePublicServiceEvent() {
  const [state, setState] = useState(getPublicServiceState);
  useEffect(() => subscribePublicService(setState), []);
  return state;
}
