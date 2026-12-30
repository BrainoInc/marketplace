export declare const TEAM_CHAT_CAPABILITY_CONTRACT_VERSIONS: {
    readonly "event.receive": 1;
    readonly "team_chat.connect": 1;
    readonly "team_chat.send": 1;
};
export type TeamChatCapabilityName = keyof typeof TEAM_CHAT_CAPABILITY_CONTRACT_VERSIONS;
export interface TeamChatConnectRequest {
    installer?: {
        email?: string;
    };
    /** The public channel Señor Braino makes his own: the plugin finds it by
     *  name or creates it, joins it, and returns it in `channels`. */
    introductionChannel?: string;
}
export interface TeamChatChannel {
    id: string;
    name: string;
}
export interface TeamChatConnectResponse {
    externalWorkspaceId: string;
    workspaceName: string;
    botUserId: string;
    installerUserId?: string;
    channels: readonly TeamChatChannel[];
}
export interface PluginEventRequest {
    body: string;
    headers: Readonly<Record<string, string>>;
    receivedAt: number;
}
export interface PluginEvent {
    id: string;
    occurredAt: string;
    kind: string;
    data: Record<string, unknown>;
}
export interface TeamChatTarget {
    kind: "channel" | "user";
    id: string;
}
/** Provider-neutral rich-message blocks. Plugins translate the small common
 * vocabulary to their provider's native presentation model (for example,
 * Slack Block Kit or Teams Adaptive Cards). `markdown` is CommonMark's inline
 * subset; `plain` is presented literally. `text` remains the mandatory
 * accessible/fallback representation of every message. */
export type TeamChatBlock = {
    type: "header";
    text: string;
} | {
    type: "context" | "section";
    text: string;
    format: "plain" | "markdown";
} | {
    type: "divider";
};
export interface TeamChatMessage {
    target: TeamChatTarget;
    text: string;
    threadId?: string;
    blocks?: readonly TeamChatBlock[];
}
export interface TeamChatSendResponse {
    externalId: string;
}
export interface TeamChatConnectCapability {
    connect(input: TeamChatConnectRequest): Promise<TeamChatConnectResponse>;
}
export interface EventReceiveCapability {
    receive(input: PluginEventRequest): Promise<readonly PluginEvent[]>;
}
export interface TeamChatSendCapability {
    send(input: TeamChatMessage): Promise<TeamChatSendResponse>;
}
export interface TeamChatCapabilityContracts {
    "event.receive": {
        input: PluginEventRequest;
        output: readonly PluginEvent[];
    };
    "team_chat.connect": {
        input: TeamChatConnectRequest;
        output: TeamChatConnectResponse;
    };
    "team_chat.send": {
        input: TeamChatMessage;
        output: TeamChatSendResponse;
    };
}
export type TeamChatCapabilityInput<K extends TeamChatCapabilityName> = TeamChatCapabilityContracts[K]["input"];
export type TeamChatCapabilityOutput<K extends TeamChatCapabilityName> = TeamChatCapabilityContracts[K]["output"];
export declare function parseTeamChatCapabilityInput<K extends TeamChatCapabilityName>(capability: K, value: unknown): TeamChatCapabilityInput<K>;
export declare function parseTeamChatCapabilityOutput<K extends TeamChatCapabilityName>(capability: K, value: unknown, _request: TeamChatCapabilityInput<K>): TeamChatCapabilityOutput<K>;
