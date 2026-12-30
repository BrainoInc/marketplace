export declare const EMAIL_CAPABILITY_CONTRACT_VERSIONS: {
    readonly "email.send": 1;
};
export type EmailCapabilityName = keyof typeof EMAIL_CAPABILITY_CONTRACT_VERSIONS;
/** Provider-neutral message. The installed plugin owns the sender identity. */
export interface EmailMessage {
    to: readonly string[];
    subject: string;
    text?: string;
    html?: string;
    replyTo?: readonly string[];
    /**
     * Extra headers, only the list-unsubscribe pair (RFC 2369, RFC 8058) that
     * lets a mail client unsubscribe its reader in one click. A provider that
     * can't set headers sends the message without them.
     */
    headers?: Readonly<Partial<Record<EmailHeaderName, string>>>;
}
/** The headers a plugin may be asked to set. */
export declare const EMAIL_HEADER_NAMES: readonly ["List-Unsubscribe", "List-Unsubscribe-Post"];
export type EmailHeaderName = (typeof EMAIL_HEADER_NAMES)[number];
export interface EmailSendResponse {
    externalId: string;
}
export interface EmailSendCapability {
    send(input: EmailMessage): Promise<EmailSendResponse>;
}
export interface EmailCapabilityContracts {
    "email.send": {
        input: EmailMessage;
        output: EmailSendResponse;
    };
}
export type EmailCapabilityInput<K extends EmailCapabilityName> = EmailCapabilityContracts[K]["input"];
export type EmailCapabilityOutput<K extends EmailCapabilityName> = EmailCapabilityContracts[K]["output"];
export declare function parseEmailCapabilityInput<K extends EmailCapabilityName>(_capability: K, value: unknown): EmailCapabilityInput<K>;
export declare function parseEmailCapabilityOutput<K extends EmailCapabilityName>(_capability: K, value: unknown, _request: EmailCapabilityInput<K>): EmailCapabilityOutput<K>;
