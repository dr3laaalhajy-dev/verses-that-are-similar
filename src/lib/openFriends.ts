import { chatOpen, chatStore } from './chatStore';

/** The friends, or their requests: inside the chat, or in the friends window while the chat is hidden or waits for the player's age. Returns whether it was the chat. */
export function openFriends(app: { setIsFriendsModalOpen: (open: boolean) => void }, requests: boolean): boolean {
  if (chatOpen(chatStore.getState())) {
    chatStore.openScreen(requests ? 'requests' : 'new');
    return true;
  }
  app.setIsFriendsModalOpen(true);
  return false;
}
