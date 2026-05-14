export interface Asset {
    id: string;
    name: string;
    type: string;
    address: string;
    existence: 'tangible' | 'intangible';
    liquidity: 'current' | 'fixed';
    usage: 'operating' | 'non-operating';
}

export interface Beneficiary {
    id: string;
    name: string;
    address: string;
    allocation: number;
    zkpEnabled?: boolean;
}

export type TriggerType = 'time-lock' | 'oracle' | 'multi-sig' | 'conditional-rules' | 'dispute-resolution';

export interface Trigger {
    id: string;
    type: TriggerType;
    description: string;
    value: string;
    daysRemaining?: number;
}

export interface Rule {
    id: string;
    type: string;
    operator: string;
    value: string;
    release: string;
}

export interface AuditEvent {
    id: string;
    action: string;
    severity: 'info' | 'warning' | 'critical';
    details?: string;
    timestamp: string;
}

export interface SecurityFinding {
    id: string;
    label: string;
    detail: string;
    status: 'pass' | 'warning' | 'fail';
    severity: 'low' | 'medium' | 'high' | 'critical';
}

export type ApiStatus = 'checking' | 'online' | 'offline';

export type AppView =
    | 'dashboard'
    | 'security'
    | 'will-type'
    | 'document'
    | 'assets'
    | 'beneficiaries'
    | 'triggers'
    | 'deploy'
    | 'simulate'
    | 'user-profile';

export interface UploadedDocument {
    category?: string;
    fileName: string;
    hash: string;
    storageUrl: string;
    sizeBytes?: number;
}

export interface DocumentData {
    uploadedDocuments?: UploadedDocument[];
    uploadedHashes?: string[];
    uploadedFileName?: string;
    [key: string]: unknown;
}

export interface WillState {
    assets: Asset[];
    beneficiaries: Beneficiary[];
    triggers: Trigger[];
    status: 'draft' | 'deploying' | 'deployed' | 'executed';
    willType: string;
    willTypeFormData: Record<string, unknown>;
    documentData: DocumentData;
    is2FAEnabled: boolean;
    isBiometricsEnabled: boolean;
    lastPing?: number;
    rules?: Rule[];
    txHash?: string;
    auditLog?: AuditEvent[];
}
