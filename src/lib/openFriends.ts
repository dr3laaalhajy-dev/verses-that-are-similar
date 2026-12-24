import { chatStore } from './chatStore';

/** The friends, or their requests: inside the chat, or in the friends window while the chat is hidden. Returns whether it was the chat. */
export function openFriends(app: { setIsFriendsModalOpen: (open: boolean) => void }, requests: boolean): boolean {
  if (chatStore.getState().visible) {
    chatStore.openScreen(requests ? 'requests' : 'new');
    return true;
  }
  app.setIsFriendsModalOpen(true);
  return false;
}
