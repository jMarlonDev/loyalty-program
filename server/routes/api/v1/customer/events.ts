import { defineWebSocketHandler } from 'nitro';
import type { CustomerEventPrincipal } from '../../../../../src/server/customer-events';
import {
  customerEventsGateway,
  forgetCustomer,
  upgradeCustomerEvents,
} from '../../../../../src/server/runtime';

export default defineWebSocketHandler({
  async upgrade(request) {
    return { context: await upgradeCustomerEvents(request) };
  },
  open(peer) {
    void customerEventsGateway().connect(
      peer,
      peer.context as CustomerEventPrincipal,
    );
  },
  message(peer, message) {
    void customerEventsGateway().message(peer.id, message.text());
  },
  close(peer) {
    void forgetCustomer(peer.id);
  },
  error(peer) {
    void forgetCustomer(peer.id);
  },
});
