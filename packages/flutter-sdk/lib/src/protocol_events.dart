/// Wire protocol event types shared with `@fluxychat/protocol`.
/// Keep in sync with `packages/protocol/protocol-events.json`.
const String fluxyProtocolVersion = '1.0.0';

const List<String> fluxyInboundEventTypes = [
  'message',
  'edit',
  'message_edit',
  'message_updated',
  'message_delete',
  'message_deleted',
  'message_expired',
  'typing',
  'cursor',
  'presence_patch',
  'subscription_succeeded',
  'subscription_count',
  'occupancy',
  'lock',
  'room_reaction',
  'member_joined',
  'member_left',
  'client_event',
  'agentTyping',
  'tool_call',
  'tool_result',
  'tool_error',
  'approval_request',
  'approval_requested',
  'approval_decision',
  'agentRun',
  'presence',
  'derived',
  'cache_snapshot',
  'server_event',
  'capability_event',
  'user_event',
  'user_subscription_succeeded',
  'state_change',
  'stream',
  'streamState',
  'location_update',
  'location_snapshot',
  'location_track_ended',
  'pong',
  'error',
];

const List<String> fluxyOutboundEventTypes = [
  'ping',
  'message',
  'stream',
  'edit',
  'reaction',
  'read',
  'delete',
  'typing',
  'cursor',
  'presence_patch',
  'client_event',
  'location_update',
  'location_track_ended',
  'agentTyping',
  'resume',
  'presence_state',
  'derived_set',
  'lock_acquire',
  'lock_release',
  'room_reaction',
  'presence_leave',
];

bool isFluxyInboundEvent(Map<String, dynamic> event) {
  final type = event['type'];
  return type is String && fluxyInboundEventTypes.contains(type);
}

bool isFluxyOutboundEvent(Map<String, dynamic> event) {
  final type = event['type'];
  return type is String && fluxyOutboundEventTypes.contains(type);
}
