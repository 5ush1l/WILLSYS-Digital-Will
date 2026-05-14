import { useEffect, useMemo, useState } from 'react';
import { ethers } from 'ethers';
import {
  Wallet,
  Users,
  Clock,
  Plus,
  Trash2,
  ArrowRight,
  Lock,
  Zap,
  CheckCircle2,
  Activity,
  ChevronRight,
  ShieldCheck,
  AlertCircle,
  Fingerprint,
  TrendingUp,
  Coins,
  History,
  FileText,
  FileSignature,
  Landmark,
  Building,
  GitBranch,
  Scale,
  X,
  LogOut,
  Check,
  Save,
  Server,
  Download,
  KeyRound,
  ShieldAlert
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ApiStatus, AppView, Asset, AuditEvent, Beneficiary, DocumentData, SecurityFinding, WillState } from './types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import DocumentUpload from './components/DocumentUpload';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const CONTRACT_ADDRESSES = {
  willSys: import.meta.env.VITE_WILLSYS_ADDRESS,
  assetManager: import.meta.env.VITE_ASSET_MANAGER_ADDRESS,
  beneficiaryManager: import.meta.env.VITE_BENEFICIARY_MANAGER_ADDRESS,
  willTypeManager: import.meta.env.VITE_WILL_TYPE_MANAGER_ADDRESS,
  digitalWill: import.meta.env.VITE_DIGITAL_WILL_ADDRESS,
};

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';
const ZERO_BYTES32 = `0x${'0'.repeat(64)}`;

interface EthereumProvider extends ethers.Eip1193Provider {
  isMetaMask?: boolean;
  providers?: EthereumProvider[];
}

interface SavedWillResponse extends Partial<WillState> {
  documentHashes?: string[];
}

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

function getUploadedDocumentHashes(documentData: DocumentData) {
  return documentData.uploadedDocuments?.map((document) => document.hash) ?? documentData.uploadedHashes ?? [];
}

function normalizeBytes32Hash(hash?: string) {
  if (!hash) return ZERO_BYTES32;

  const normalized = hash.startsWith('0x') ? hash : `0x${hash}`;
  return /^0x[0-9a-fA-F]{64}$/.test(normalized) ? normalized : ZERO_BYTES32;
}

function getWalletErrorCode(error: unknown) {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'number' ? code : undefined;
  }

  return undefined;
}

function isEthereumAddress(address: string) {
  return ethers.isAddress(address.trim());
}

function createAuditEvent(action: string, severity: AuditEvent['severity'] = 'info', details?: string): AuditEvent {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    action,
    severity,
    details,
    timestamp: new Date().toISOString()
  };
}

function buildSecurityFindings(state: WillState, userAddress: string, apiStatus: ApiStatus): SecurityFinding[] {
  const documentHashes = getUploadedDocumentHashes(state.documentData);
  const allocationTotal = state.beneficiaries.reduce((sum, beneficiary) => sum + beneficiary.allocation, 0);
  const invalidBeneficiaries = state.beneficiaries.filter((beneficiary) => !isEthereumAddress(beneficiary.address));
  const invalidDocumentHashes = documentHashes.filter((hash) => !/^0x[0-9a-fA-F]{64}$/.test(hash));
  const hasWillSysAddress = Boolean(CONTRACT_ADDRESSES.willSys && isEthereumAddress(CONTRACT_ADDRESSES.willSys));

  return [
    {
      id: 'wallet',
      label: 'Wallet Identity',
      detail: userAddress && isEthereumAddress(userAddress) ? 'Connected wallet address is valid.' : 'Connect a valid wallet before saving or deployment.',
      status: userAddress && isEthereumAddress(userAddress) ? 'pass' : 'fail',
      severity: 'critical'
    },
    {
      id: 'documents',
      label: 'Document Integrity',
      detail: documentHashes.length > 0 && invalidDocumentHashes.length === 0 ? `${documentHashes.length} document hash value(s) are ready for blockchain anchoring.` : 'Upload documents so the will has valid bytes32 evidence hashes.',
      status: documentHashes.length > 0 && invalidDocumentHashes.length === 0 ? 'pass' : 'fail',
      severity: 'high'
    },
    {
      id: 'beneficiaries',
      label: 'Beneficiary Controls',
      detail: allocationTotal === 100 && invalidBeneficiaries.length === 0 ? 'Beneficiary allocation totals 100% and all wallet addresses are valid.' : 'Beneficiaries must use valid wallet addresses and total exactly 100%.',
      status: allocationTotal === 100 && invalidBeneficiaries.length === 0 ? 'pass' : 'fail',
      severity: 'critical'
    },
    {
      id: 'contracts',
      label: 'Contract Configuration',
      detail: hasWillSysAddress ? 'WillSys contract address is configured and valid.' : 'Set VITE_WILLSYS_ADDRESS in the environment before real deployment.',
      status: hasWillSysAddress ? 'pass' : 'fail',
      severity: 'critical'
    },
    {
      id: 'account-recovery',
      label: 'Account Recovery',
      detail: state.is2FAEnabled && state.isBiometricsEnabled ? 'Two-factor confirmation and biometric recovery are enabled.' : 'Enable two-factor confirmation and biometric recovery for stronger operational security.',
      status: state.is2FAEnabled && state.isBiometricsEnabled ? 'pass' : 'warning',
      severity: 'medium'
    },
    {
      id: 'api',
      label: 'Backend Availability',
      detail: apiStatus === 'online' ? 'Document hashing and save API is reachable.' : apiStatus === 'checking' ? 'Checking document API health.' : 'Document API is offline. Saves and uploads will fail until it is running.',
      status: apiStatus === 'online' ? 'pass' : apiStatus === 'checking' ? 'warning' : 'fail',
      severity: apiStatus === 'offline' ? 'high' : 'medium'
    }
  ];
}

function calculateSecurityScore(findings: SecurityFinding[]) {
  const weights: Record<SecurityFinding['severity'], number> = {
    low: 8,
    medium: 12,
    high: 20,
    critical: 28
  };

  const total = findings.reduce((sum, finding) => sum + weights[finding.severity], 0);
  const earned = findings.reduce((sum, finding) => {
    if (finding.status === 'pass') return sum + weights[finding.severity];
    if (finding.status === 'warning') return sum + weights[finding.severity] * 0.45;
    return sum;
  }, 0);

  return Math.round((earned / total) * 100);
}

function App() {
  const [walletConnected, setWalletConnected] = useState(false);
  const [userAddress, setUserAddress] = useState('');
  const [view, setView] = useState<AppView>('dashboard');
  const [simulationStep, setSimulationStep] = useState(0);
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [isPulseSending, setIsPulseSending] = useState(false);
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [state, setState] = useState<WillState>({
    assets: [
      { id: '1', name: 'Ethereum (ETH)', type: 'Crypto', address: '0x71C344A86C722CB8C6339185672054D132D53E12', existence: 'intangible', liquidity: 'current', usage: 'operating' },
      { id: '2', name: 'Bored Ape #4432', type: 'NFTs', address: '0xBC4CA0EDA7647A8AB7C2061C2E118A18A936FEDA', existence: 'intangible', liquidity: 'fixed', usage: 'non-operating' },
      { id: '3', name: 'Savings Wallet', type: 'Bank Account', address: '0x321344A86C722CB8C6339185672054D132D9876', existence: 'intangible', liquidity: 'current', usage: 'non-operating' }
    ],
    beneficiaries: [
      { id: '1', name: 'Sarah (Spouse)', address: '0x1234567890AbcdEF1234567890aBCdEF12345678', allocation: 100 }
    ],
    triggers: [
      { id: '1', type: 'time-lock', description: 'Inactivity Check', value: '12 Months', daysRemaining: 365 },
      { id: '2', type: 'oracle', description: 'Gov Registry', value: 'Verified Death Certificate' },
      { id: '3', type: 'conditional-rules', description: 'Condition Based', value: '3 Rules Active' },
      { id: '4', type: 'dispute-resolution', description: 'Legal Intervention', value: '14-Day Window' }
    ],
    status: 'draft',
    willType: 'Simple Will',
    willTypeFormData: {},
    documentData: {},
    is2FAEnabled: false,
    isBiometricsEnabled: false,
    auditLog: [
      createAuditEvent('Workspace initialized', 'info', 'Local WILLSYS planning session started.')
    ]
  });

  const [newAsset, setNewAsset] = useState<Omit<Asset, 'id'>>({
    name: '',
    type: 'Crypto',
    address: '',
    existence: 'intangible',
    liquidity: 'current',
    usage: 'non-operating'
  });
  const [newBeneficiary, setNewBeneficiary] = useState<Omit<Beneficiary, 'id'>>({ name: '', address: '', allocation: 0, zkpEnabled: false });
  const [isAddAssetOpen, setIsAddAssetOpen] = useState(false);
  const [isAssetTypeOpen, setIsAssetTypeOpen] = useState(false);
  const [isAssetPurposeOpen, setIsAssetPurposeOpen] = useState(false);

  const totalAllocation = state.beneficiaries.reduce((acc, b) => acc + b.allocation, 0);
  const securityFindings = useMemo(() => buildSecurityFindings(state, userAddress, apiStatus), [apiStatus, state, userAddress]);
  const securityScore = useMemo(() => calculateSecurityScore(securityFindings), [securityFindings]);
  const blockingFindings = securityFindings.filter((finding) => finding.status === 'fail' && ['high', 'critical'].includes(finding.severity));
  const isDocumentsDone = getUploadedDocumentHashes(state.documentData).length > 0 || Boolean(state.documentData.uploadedFileName);
  const isReadyToDeploy = blockingFindings.length === 0 && state.assets.length > 0 && state.beneficiaries.length > 0 && totalAllocation === 100 && isDocumentsDone;

  useEffect(() => {
    let isMounted = true;

    fetch(`${API_BASE_URL}/api/health`)
      .then((response) => {
        if (!response.ok) throw new Error('API health check failed');
        return response.json();
      })
      .then(() => {
        if (isMounted) setApiStatus('online');
      })
      .catch(() => {
        if (isMounted) setApiStatus('offline');
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const appendAuditEvent = (event: AuditEvent) => {
    setState(prev => ({
      ...prev,
      auditLog: [event, ...(prev.auditLog || [])].slice(0, 50)
    }));
  };

  const saveWillToBackend = async (currentState: WillState) => {
    if (!userAddress) {
      alert("Connect your wallet before saving progress.");
      return false;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/save-will`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...currentState,
          userAddress,
          documentHashes: getUploadedDocumentHashes(currentState.documentData)
        }),
      });
      if (response.ok) {
        const savedAt = new Date().toLocaleString();
        setLastSavedAt(savedAt);
        appendAuditEvent(createAuditEvent('Progress saved', 'info', `Backend accepted the latest will snapshot at ${savedAt}.`));
        console.log("Will data successfully saved to backend");
        return true;
      }
      const details = await response.json().catch(() => null);
      console.error("Backend rejected save request:", details);
      alert("Save failed. Please review beneficiary addresses, document hashes, and API status.");
    } catch (error) {
      console.error("Failed to save will to backend:", error);
      alert("Save failed. Start the backend server and try again.");
    }

    return false;
  };

  const handleDeploy = async () => {
    if (!walletConnected || !userAddress) {
      alert("Please connect your wallet first.");
      return;
    }

    if (!isReadyToDeploy) {
      alert(`Deployment blocked by security checks:\n${blockingFindings.map((finding) => `- ${finding.label}`).join('\n')}`);
      appendAuditEvent(createAuditEvent('Deployment blocked', 'critical', 'Security Center prevented deployment because required controls were not complete.'));
      return;
    }

    try {
      setState(prev => ({ ...prev, status: 'deploying' }));
      console.log("Initializing Blockchain Deployment...");

      const docHashes = getUploadedDocumentHashes(state.documentData);
      const formattedHash = normalizeBytes32Hash(docHashes[0]);

      if (!window.ethereum) throw new Error("MetaMask not found!");
      if (!CONTRACT_ADDRESSES.willSys || !ethers.isAddress(CONTRACT_ADDRESSES.willSys)) {
        throw new Error("WillSys contract address is missing or invalid.");
      }

      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();

      if (state.is2FAEnabled) {
        await signer.signMessage(`WILLSYS deployment approval\nWallet: ${userAddress}\nWill type: ${state.willType}\nTimestamp: ${new Date().toISOString()}`);
      }

      const willSysAbi = [
        "function deployWill(string calldata _willType, bytes32 _documentHash) external"
      ];

      const willSysContract = new ethers.Contract(CONTRACT_ADDRESSES.willSys, willSysAbi, signer);

      console.log(`Connecting to WillSys at: ${CONTRACT_ADDRESSES.willSys}`);
      console.log(`Sending Hash: ${formattedHash}`);

      const tx = await willSysContract.deployWill(state.willType || "Standard Digital Will", formattedHash);

      console.log("Transaction Sent! Waiting for confirmation...");
      const receipt = await tx.wait();
      if (!receipt) {
        throw new Error("Transaction was submitted but no receipt was returned.");
      }

      console.log("Transaction Confirmed!", receipt);

      const newState: WillState = {
        ...state,
        status: 'deployed',
        txHash: receipt.hash,
        lastPing: Date.now()
      };
      setState(newState);
      await saveWillToBackend(newState);
      appendAuditEvent(createAuditEvent('Will deployed', 'critical', `Deployment transaction confirmed: ${receipt.hash}`));
      setActiveModal('deployment-success');
    } catch (error) {
      console.error("Blockchain Deployment Error:", error);
      alert("Deployment failed. Check console for details.");
      setState(prev => ({ ...prev, status: 'draft' }));
    }
  };

  const loadUserWill = async (address: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/get-will/${address}`);
      if (response.ok) {
        const savedWill = await response.json() as SavedWillResponse;
        setState(prev => ({
          ...prev,
          willType: savedWill.willType || prev.willType,
          status: savedWill.status || prev.status,
          txHash: savedWill.txHash || prev.txHash,
          assets: savedWill.assets || prev.assets,
          beneficiaries: savedWill.beneficiaries || prev.beneficiaries,
          willTypeFormData: savedWill.willTypeFormData || prev.willTypeFormData,
          is2FAEnabled: savedWill.is2FAEnabled ?? prev.is2FAEnabled,
          isBiometricsEnabled: savedWill.isBiometricsEnabled ?? prev.isBiometricsEnabled,
          auditLog: savedWill.auditLog || prev.auditLog,
          documentData: {
            ...prev.documentData,
            uploadedHashes: savedWill.documentHashes || []
          }
        }));
        console.log("Loaded will from MongoDB");
      }
    } catch (error) {
      console.error("Failed to fetch will from MongoDB:", error);
    }
  };

  const connectWallet = async () => {
    let ethereum = window.ethereum;

    if (ethereum?.providers) {
      ethereum = ethereum.providers.find((provider) => provider.isMetaMask) || ethereum.providers[0];
    }

    if (ethereum) {
      try {
        await ethereum.request({
          method: 'wallet_requestPermissions',
          params: [{ eth_accounts: {} }]
        });

        const accounts = await ethereum.request({ method: 'eth_requestAccounts' });

        if (accounts && accounts.length > 0) {
          const provider = new ethers.BrowserProvider(ethereum);
          const signer = await provider.getSigner();
          const address = await signer.getAddress();

          setUserAddress(address);
          setWalletConnected(true);
          appendAuditEvent(createAuditEvent('Wallet connected', 'info', `Connected ${address.slice(0, 6)}...${address.slice(-4)}.`));

          await loadUserWill(address);
        }
      } catch {
        try {
          const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
          if (accounts && accounts.length > 0) {
            const provider = new ethers.BrowserProvider(ethereum);
            const signer = await provider.getSigner();
            const address = await signer.getAddress();
            setUserAddress(address);
            setWalletConnected(true);
            appendAuditEvent(createAuditEvent('Wallet connected', 'info', `Connected ${address.slice(0, 6)}...${address.slice(-4)}.`));
            await loadUserWill(address);
          }
        } catch (retryError: unknown) {
          const errorCode = getWalletErrorCode(retryError);
          if (errorCode === 4001) {
            alert("Connection request was rejected. Please open MetaMask and approve.");
          } else if (errorCode === -32002) {
            alert("A connection request is already pending in MetaMask.");
          } else {
            console.error("Connection error:", retryError);
            alert("Failed to connect to MetaMask. Please make sure it's unlocked.");
          }
        }
      }
    } else {
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      if (isMobile) {
        const dappUrl = window.location.href.split('//')[1];
        window.open(`https://metamask.app.link/dapp/${dappUrl}`, '_blank');
      } else {
        alert("MetaMask not detected! Please install the MetaMask extension.");
      }
    }
  };

  const handlePulse = () => {
    setIsPulseSending(true);
    setTimeout(() => {
      setState(prev => ({ ...prev, lastPing: Date.now() }));
      appendAuditEvent(createAuditEvent('Heartbeat pulse recorded', 'info', 'Owner activity timestamp was refreshed locally.'));
      setIsPulseSending(false);
    }, 1500);
  };

  const addAsset = () => {
    const requiresWalletAddress = ['Crypto', 'NFTs', 'Hardware Wallets'].includes(newAsset.type);

    if (!newAsset.name.trim() || !newAsset.address.trim()) {
      alert("Add an asset name and details before saving.");
      return;
    }

    if (requiresWalletAddress && !isEthereumAddress(newAsset.address)) {
      alert("Crypto, NFT, and hardware wallet assets must use a valid Ethereum address.");
      return;
    }

    setState(prev => ({
      ...prev,
      assets: [...prev.assets, { ...newAsset, id: Date.now().toString() }],
      auditLog: [
        createAuditEvent('Asset registered', 'info', `${newAsset.name} was added to the estate inventory.`),
        ...(prev.auditLog || [])
      ].slice(0, 50)
    }));
    setNewAsset({
      name: '',
      type: 'Crypto',
      address: '',
      existence: 'intangible',
      liquidity: 'current',
      usage: 'non-operating'
    });
  };

  const removeAsset = (id: string) => {
    setState(prev => ({
      ...prev,
      assets: prev.assets.filter(a => a.id !== id),
      auditLog: [
        createAuditEvent('Asset removed', 'warning', 'An asset was removed from the estate inventory.'),
        ...(prev.auditLog || [])
      ].slice(0, 50)
    }));
  };

  const addBeneficiary = () => {
    const nextAllocation = totalAllocation + newBeneficiary.allocation;

    if (!newBeneficiary.name.trim() || !newBeneficiary.address.trim() || newBeneficiary.allocation <= 0) {
      alert("Add a beneficiary name, wallet address, and allocation greater than 0%.");
      return;
    }

    if (!isEthereumAddress(newBeneficiary.address)) {
      alert("Beneficiary wallet address is not a valid Ethereum address.");
      return;
    }

    if (state.beneficiaries.some((beneficiary) => beneficiary.address.toLowerCase() === newBeneficiary.address.toLowerCase())) {
      alert("This beneficiary wallet is already listed.");
      return;
    }

    if (nextAllocation > 100) {
      alert(`Allocation cannot exceed 100%. Remaining allocation is ${100 - totalAllocation}%.`);
      return;
    }

    setState(prev => ({
      ...prev,
      beneficiaries: [...prev.beneficiaries, { ...newBeneficiary, id: Date.now().toString() }],
      auditLog: [
        createAuditEvent('Beneficiary added', 'critical', `${newBeneficiary.name} was added with ${newBeneficiary.allocation}% allocation.`),
        ...(prev.auditLog || [])
      ].slice(0, 50)
    }));
    setNewBeneficiary({ name: '', address: '', allocation: 0, zkpEnabled: false });
  };

  const removeBeneficiary = (id: string) => {
    setState(prev => ({
      ...prev,
      beneficiaries: prev.beneficiaries.filter(b => b.id !== id),
      auditLog: [
        createAuditEvent('Beneficiary removed', 'critical', 'A beneficiary was removed from the will plan.'),
        ...(prev.auditLog || [])
      ].slice(0, 50)
    }));
  };

  const toggle2FA = () => {
    setState(prev => ({ ...prev, is2FAEnabled: !prev.is2FAEnabled }));
    appendAuditEvent(createAuditEvent(state.is2FAEnabled ? 'Two-factor disabled' : 'Two-factor enabled', state.is2FAEnabled ? 'warning' : 'critical'));
    alert(state.is2FAEnabled ? "Two-Factor Authentication Disabled" : "Two-Factor Authentication Enabled Successfully!");
  };

  const toggleBiometrics = () => {
    if (!state.isBiometricsEnabled) {
      alert("Scanning Biometrics... Please wait.");
      setTimeout(() => {
        setState(prev => ({ ...prev, isBiometricsEnabled: true }));
        appendAuditEvent(createAuditEvent('Biometric recovery enabled', 'critical', 'Biometric recovery simulation completed.'));
        alert("Biometric Fingerprint registered successfully!");
      }, 2000);
    } else {
      setState(prev => ({ ...prev, isBiometricsEnabled: false }));
      appendAuditEvent(createAuditEvent('Biometric recovery disabled', 'warning'));
      alert("Biometric Recovery Disabled");
    }
  };

  const exportRecoveryKit = () => {
    const recoveryKit = {
      generatedAt: new Date().toISOString(),
      ownerWallet: userAddress,
      willType: state.willType,
      status: state.status,
      documentHashes: getUploadedDocumentHashes(state.documentData),
      assets: state.assets.map(({ id, name, type, existence, liquidity, usage }) => ({ id, name, type, existence, liquidity, usage })),
      beneficiaries: state.beneficiaries.map(({ id, name, allocation, zkpEnabled }) => ({ id, name, allocation, zkpEnabled })),
      securityScore,
      findings: securityFindings,
      note: 'This recovery kit never includes private keys or seed phrases.'
    };
    const blob = new Blob([JSON.stringify(recoveryKit, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `willsys-recovery-kit-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    appendAuditEvent(createAuditEvent('Recovery kit exported', 'warning', 'A no-private-key recovery kit was generated for offline safekeeping.'));
  };

  if (!walletConnected) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden">
        {/* Background Gradients */}
        <div className="absolute top-0 left-0 w-full h-full -z-10">
          <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-500/10 rounded-full blur-[120px] animate-pulse-slow"></div>
          <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px] animate-pulse-slow"></div>
        </div>

        <div className="max-w-4xl w-full text-center space-y-12 animate-fade-in">
          <div className="flex justify-center">
            <div className="w-20 h-20 bg-primary-500/20 rounded-3xl flex items-center justify-center border border-primary-500/30 shadow-lg shadow-primary-500/10">
              <ShieldCheck className="w-10 h-10 text-primary-400" />
            </div>
          </div>

          <div className="space-y-4">
            <h1 className="text-6xl font-black tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white via-white to-slate-500">
              Digital Will & Inheritance
            </h1>
            <p className="text-xl text-slate-400 max-w-2xl mx-auto leading-relaxed">
              Automate your asset transition with blockchain-powered smart contracts. Secure, non-custodial, and fully decentralized.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6 max-w-3xl mx-auto">
            <div className="glass p-6 rounded-2xl border border-white/5 text-left space-y-3">
              <Fingerprint className="w-6 h-6 text-primary-400" />
              <h3 className="font-bold text-white">Non-Custodial</h3>
              <p className="text-sm text-slate-400">You maintain full control. We never store your private keys or seed phrases.</p>
            </div>
            <div className="glass p-6 rounded-2xl border border-white/5 text-left space-y-3">
              <Zap className="w-6 h-6 text-yellow-400" />
              <h3 className="font-bold text-white">Automated</h3>
              <p className="text-sm text-slate-400">Smart contracts execute instantly when your predefined conditions are met.</p>
            </div>
            <div className="glass p-6 rounded-2xl border border-white/5 text-left space-y-3">
              <Lock className="w-6 h-6 text-green-400" />
              <h3 className="font-bold text-white">Immutable</h3>
              <p className="text-sm text-slate-400">Once deployed, your rules are set in stone on the blockchain for ultimate security.</p>
            </div>
          </div>

          <button
            onClick={connectWallet}
            className="group relative px-10 py-5 bg-primary-500 text-white rounded-full font-bold text-xl transition-all hover:scale-105 active:scale-95 flex items-center gap-3 mx-auto shadow-2xl shadow-primary-500/20"
          >
            Login to WILLSYS
            <ArrowRight className="w-6 h-6 group-hover:translate-x-1 transition-transform" />
            <div className="absolute inset-0 bg-primary-400 blur-xl opacity-20 -z-10 group-hover:opacity-40 transition-opacity"></div>
          </button>
        </div>
      </div>
    );
  }

  const SidebarItem = ({ icon: Icon, label, id, active }: { icon: LucideIcon, label: string, id: AppView, active: boolean }) => (
    <button
      onClick={() => setView(id)}
      className={cn(
        "w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all",
        active ? "bg-primary-500/10 text-primary-400 border border-primary-500/20 shadow-sm" : "text-slate-400 hover:text-white hover:bg-white/5"
      )}
    >
      <Icon className="w-5 h-5" />
      <span className="font-medium">{label}</span>
      {active && <ChevronRight className="w-4 h-4 ml-auto" />}
    </button>
  );


  return (
    <div className="min-h-screen flex bg-[#0f172a] text-slate-200">
      {/* Sidebar */}
      <aside className="w-72 border-r border-white/5 p-6 space-y-8 flex flex-col sticky top-0 h-screen overflow-y-auto">
        <div className="flex items-center gap-3 px-2">
          <div className="w-10 h-10 bg-primary-500 flex items-center justify-center rounded-xl font-bold shadow-lg shadow-primary-500/20">
            W
          </div>
          <span className="text-xl font-bold tracking-tight text-white">WILLSYS</span>
        </div>

        <nav className="space-y-2 flex-grow">
          <SidebarItem icon={TrendingUp} label="Dashboard" id="dashboard" active={view === 'dashboard'} />
          <SidebarItem icon={ShieldAlert} label="Security Center" id="security" active={view === 'security'} />
          <SidebarItem icon={FileText} label="Will Type" id="will-type" active={view === 'will-type'} />
          <SidebarItem icon={FileSignature} label="Will Document" id="document" active={view === 'document'} />
          <SidebarItem icon={Coins} label="Asset Management" id="assets" active={view === 'assets'} />
          <SidebarItem icon={Users} label="Beneficiaries" id="beneficiaries" active={view === 'beneficiaries'} />
          <SidebarItem icon={Activity} label="Triggers" id="triggers" active={view === 'triggers'} />
          <SidebarItem icon={ShieldCheck} label="Final Deployment" id="deploy" active={view === 'deploy'} />
          <div className="pt-4 border-t border-white/5">
            <SidebarItem icon={Users} label="User Profile" id="user-profile" active={view === 'user-profile'} />
          </div>
        </nav>

        <div className="mt-auto space-y-4">
          <button
            onClick={async () => {
              const didSave = await saveWillToBackend(state);
              if (didSave) alert("Progress saved to server!");
            }}
            className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white font-bold text-sm transition-all flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4 text-primary-400" /> Save Progress
          </button>
          {lastSavedAt && <p className="text-[11px] text-slate-500 text-center">Last saved {lastSavedAt}</p>}

          <div className="glass p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 uppercase font-bold tracking-widest">Wallet</span>
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-mono text-slate-300">{userAddress ? `${userAddress.slice(0, 6)}...${userAddress.slice(-4)}` : '0x71C...3E12'}</p>
              <button
                onClick={() => {
                  setWalletConnected(false);
                  setUserAddress('');
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-red-400 transition-all group"
                title="Logout"
              >
                <LogOut className="w-4 h-4 group-hover:scale-110 transition-transform" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-grow p-8 max-w-7xl mx-auto w-full">
        {view === 'security' && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex flex-col md:flex-row justify-between gap-4 md:items-end">
              <div>
                <h2 className="text-3xl font-bold text-white">Security Center</h2>
                <p className="text-slate-400">Review operational readiness, backend availability, identity controls, and audit history.</p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={exportRecoveryKit}
                  className="px-5 py-3 bg-white text-slate-900 rounded-xl font-bold transition-colors hover:bg-slate-200 flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Export Kit
                </button>
                <button
                  onClick={() => saveWillToBackend(state)}
                  className="px-5 py-3 bg-primary-500 hover:bg-primary-600 text-white rounded-xl font-bold transition-colors flex items-center gap-2"
                >
                  <Save className="w-4 h-4" /> Save Snapshot
                </button>
              </div>
            </div>

            <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-6">
              <div className="glass p-8 rounded-3xl border border-white/5 space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">Readiness Score</p>
                    <p className={cn("text-6xl font-black mt-2", securityScore >= 85 ? "text-green-400" : securityScore >= 65 ? "text-yellow-400" : "text-red-400")}>{securityScore}</p>
                  </div>
                  <div className={cn(
                    "w-20 h-20 rounded-full border flex items-center justify-center",
                    securityScore >= 85 ? "bg-green-500/10 border-green-500/30 text-green-400" : securityScore >= 65 ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-400" : "bg-red-500/10 border-red-500/30 text-red-400"
                  )}>
                    <ShieldCheck className="w-10 h-10" />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400 flex items-center gap-2"><Server className="w-4 h-4" /> API</span>
                    <span className={cn("font-bold uppercase text-xs", apiStatus === 'online' ? "text-green-400" : apiStatus === 'checking' ? "text-yellow-400" : "text-red-400")}>{apiStatus}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400 flex items-center gap-2"><KeyRound className="w-4 h-4" /> Document Hashes</span>
                    <span className="font-bold text-white">{getUploadedDocumentHashes(state.documentData).length}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400 flex items-center gap-2"><Users className="w-4 h-4" /> Allocation</span>
                    <span className={cn("font-bold", totalAllocation === 100 ? "text-green-400" : "text-yellow-400")}>{totalAllocation}%</span>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {securityFindings.map((finding) => (
                  <div key={finding.id} className={cn(
                    "glass p-5 rounded-2xl border space-y-3",
                    finding.status === 'pass' ? "border-green-500/20 bg-green-500/5" : finding.status === 'warning' ? "border-yellow-500/20 bg-yellow-500/5" : "border-red-500/20 bg-red-500/5"
                  )}>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-bold text-white">{finding.label}</h3>
                      <span className={cn(
                        "text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-full border",
                        finding.status === 'pass' ? "text-green-400 border-green-500/20 bg-green-500/10" : finding.status === 'warning' ? "text-yellow-400 border-yellow-500/20 bg-yellow-500/10" : "text-red-400 border-red-500/20 bg-red-500/10"
                      )}>{finding.status}</span>
                    </div>
                    <p className="text-sm text-slate-400 leading-relaxed">{finding.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass p-8 rounded-3xl border border-white/5 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-white">Immutable-Style Audit Trail</h3>
                <span className="text-xs text-slate-500 uppercase font-bold tracking-widest">{state.auditLog?.length || 0} events</span>
              </div>
              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-2">
                {(state.auditLog || []).length === 0 && <p className="text-sm text-slate-500">No audit events recorded yet.</p>}
                {(state.auditLog || []).map((event) => (
                  <div key={event.id} className="flex gap-4 p-4 bg-white/5 rounded-2xl border border-white/5">
                    <div className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                      event.severity === 'critical' ? "bg-red-500/10 text-red-400" : event.severity === 'warning' ? "bg-yellow-500/10 text-yellow-400" : "bg-primary-500/10 text-primary-400"
                    )}>
                      <Activity className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-white">{event.action}</p>
                      {event.details && <p className="text-sm text-slate-400 mt-1">{event.details}</p>}
                      <p className="text-xs text-slate-600 mt-2">{new Date(event.timestamp).toLocaleString()}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {view === 'user-profile' && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex justify-between items-end">
              <div>
                <h2 className="text-3xl font-bold text-white">User Profile</h2>
                <p className="text-slate-400">Manage your account security and blockchain identity.</p>
              </div>
              <button
                onClick={() => { setWalletConnected(false); setUserAddress(''); setView('dashboard'); }}
                className="px-6 py-3 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-xl font-bold transition-all flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" /> Logout Account
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <div className="glass p-8 rounded-[32px] border border-white/5 space-y-6">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 bg-primary-500/20 rounded-2xl flex items-center justify-center">
                    <Wallet className="w-8 h-8 text-primary-400" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white">Wallet Connection</h3>
                    <p className="text-sm text-slate-500 font-mono">{userAddress}</p>
                  </div>
                </div>
                <div className="pt-6 border-t border-white/5 space-y-4">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Network Status</span>
                    <span className="px-3 py-1 bg-green-500/10 text-green-400 text-xs font-bold rounded-full border border-green-500/20 uppercase tracking-widest">Connected</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Last Session</span>
                    <span className="text-sm text-white font-medium">{new Date().toLocaleString()}</span>
                  </div>
                </div>
              </div>

              <div className="glass p-8 rounded-[32px] border border-white/5 space-y-6">
                <h3 className="text-xl font-bold text-white flex items-center gap-3">
                  <Lock className="w-5 h-5 text-yellow-400" /> Security Settings
                </h3>
                <div className="space-y-4">
                  <div
                    onClick={toggle2FA}
                    className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/5 cursor-pointer hover:bg-white/10 transition-all"
                  >
                    <div>
                      <p className="font-bold text-white">Two-Factor Authentication</p>
                      <p className="text-xs text-slate-500">Require additional verification for deployments.</p>
                    </div>
                    <div className={cn(
                      "w-12 h-6 rounded-full relative transition-colors",
                      state.is2FAEnabled ? "bg-primary-500" : "bg-slate-700"
                    )}>
                      <div className={cn(
                        "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                        state.is2FAEnabled ? "right-1" : "left-1"
                      )}></div>
                    </div>
                  </div>
                  <div
                    onClick={toggleBiometrics}
                    className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/5 cursor-pointer hover:bg-white/10 transition-all"
                  >
                    <div>
                      <p className="font-bold text-white">Biometric Recovery</p>
                      <p className="text-xs text-slate-500">Enable ZK-Proof recovery for lost wallets.</p>
                    </div>
                    <div className={cn(
                      "w-12 h-6 rounded-full relative transition-colors",
                      state.isBiometricsEnabled ? "bg-primary-500" : "bg-slate-700"
                    )}>
                      <div className={cn(
                        "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                        state.isBiometricsEnabled ? "right-1" : "left-1"
                      )}></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {view === 'dashboard' && (() => {
          const isWillTypeDone = !!state.willType;
          const isDocumentsDone = Object.keys(state.documentData).length > 0 || !!state.documentData?.uploadedFileName;
          const isAssetsDone = state.assets.length > 0;
          const isBeneficiariesDone = state.beneficiaries.length > 0 && totalAllocation === 100;
          const isTriggersDone = state.triggers.length > 0;

          const steps = [
            { id: 'will-type', name: 'Will Type', done: isWillTypeDone },
            { id: 'document', name: 'Documents', done: isDocumentsDone },
            { id: 'assets', name: 'Assets', done: isAssetsDone },
            { id: 'beneficiaries', name: 'Beneficiaries', done: isBeneficiariesDone },
            { id: 'triggers', name: 'Triggers', done: isTriggersDone }
          ];

          return (
            <div className="space-y-6 animate-fade-in">
              {/* Header section */}
              <div className="flex flex-col md:flex-row gap-6 justify-between items-start md:items-end">
                <div>
                  <h2 className="text-3xl font-bold text-white mb-2">User Dashboard</h2>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 px-3 py-1 bg-white/5 border border-white/10 rounded-full text-xs text-slate-400 font-mono">
                      <Wallet className="w-3 h-3 text-primary-400" />
                      {userAddress ? `${userAddress.slice(0, 6)}...${userAddress.slice(-4)}` : 'Wallet Not Connected'}
                    </div>
                    <div className={cn(
                      "px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest border",
                      state.status === 'deployed'
                        ? "bg-green-500/10 text-green-400 border-green-500/20"
                        : state.status === 'executed'
                          ? "bg-purple-500/10 text-purple-400 border-purple-500/20"
                          : "bg-yellow-500/10 text-yellow-400 border-yellow-500/20"
                    )}>
                      {state.status}
                    </div>
                  </div>
                </div>
              </div>

              {/* Main Stats */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="glass p-6 rounded-3xl border border-white/5 flex flex-col justify-center">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-2"><Coins className="w-4 h-4" /> Total Assets</span>
                  <span className="text-4xl font-black text-white">{state.assets.length}</span>
                </div>
                <div className="glass p-6 rounded-3xl border border-white/5 flex flex-col justify-center">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-2"><Users className="w-4 h-4" /> Beneficiaries</span>
                  <span className="text-4xl font-black text-white">{state.beneficiaries.length}</span>
                </div>
                <button onClick={() => setView('security')} className="glass p-6 rounded-3xl border border-white/5 flex flex-col justify-center text-left hover:border-primary-500/30 transition-colors">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-2"><ShieldAlert className="w-4 h-4" /> Security Score</span>
                  <span className={cn("text-4xl font-black", securityScore >= 85 ? "text-green-400" : securityScore >= 65 ? "text-yellow-400" : "text-red-400")}>{securityScore}</span>
                </button>
                <div className="glass p-6 rounded-3xl border border-white/5 flex flex-col justify-center col-span-2 md:col-span-2">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-2"><History className="w-4 h-4" /> Blockchain Transaction Hash</span>
                  {state.status === 'deployed' ? (
                    <span className="text-sm font-mono text-primary-400 break-all bg-primary-500/10 p-3 rounded-xl border border-primary-500/20">
                      {state.txHash || '0x4f8a9...e92b (Simulated)'}
                    </span>
                  ) : (
                    <span className="text-sm font-medium text-slate-500 mt-1 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4" /> Not Deployed Yet
                    </span>
                  )}
                </div>
              </div>

              {/* Progress Indicator */}
              <div className="glass p-8 rounded-3xl border border-white/5">
                <h3 className="text-sm font-bold text-white uppercase tracking-widest mb-8">Setup Progress</h3>
                <div className="flex flex-col md:flex-row justify-between gap-4 relative">
                  {/* Connecting line (hidden on mobile) */}
                  <div className="hidden md:block absolute top-6 left-10 right-10 h-0.5 bg-white/5 z-0" />

                  {steps.map((step, idx) => (
                    <div key={step.id} className="relative z-10 flex flex-row md:flex-col items-center gap-4 md:gap-3 flex-1">
                      <button
                        onClick={() => setView(step.id as AppView)}
                        className={cn(
                          "w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all shrink-0",
                          step.done
                            ? "bg-primary-500 border-primary-400 shadow-[0_0_15px_rgba(59,130,246,0.3)]"
                            : "bg-[#0f172a] border-white/10 hover:border-white/20"
                        )}
                      >
                        {step.done ? <Check className="w-6 h-6 text-white" /> : <span className="text-slate-500 font-bold">{idx + 1}</span>}
                      </button>
                      <div className="text-left md:text-center">
                        <p className={cn("text-sm font-bold", step.done ? "text-white" : "text-slate-500")}>{step.name}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Contract Maintenance (if deployed) */}
              {state.status === 'deployed' && (
                <div className="glass p-6 rounded-3xl border border-blue-500/30 bg-blue-500/5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <Activity className="w-5 h-5 text-blue-400" />
                      Contract Maintenance
                    </h3>
                    <p className="text-slate-400 text-sm mt-1">Keep your time-lock active by sending a pulse to the smart contract.</p>
                  </div>
                  <button
                    onClick={handlePulse}
                    disabled={isPulseSending}
                    className="px-6 py-3 bg-blue-500 hover:bg-blue-600 text-white text-sm font-bold rounded-xl transition-all shadow-lg active:scale-95 shrink-0"
                  >
                    {isPulseSending ? 'Sending...' : 'Send Pulse'}
                  </button>
                </div>
              )}

              {/* Deploy Action */}
              {state.status === 'draft' && (
                <div className="flex justify-end pt-4">
                  <button
                    onClick={() => setView('deploy')}
                    className="px-8 py-4 bg-primary-500 hover:bg-primary-600 disabled:opacity-50 text-white font-bold rounded-2xl transition-all shadow-lg shadow-primary-500/20"
                    disabled={steps.some(s => !s.done)}
                  >
                    Go to Final Deployment
                  </button>
                </div>
              )}

              {/* Simulation Call-to-Action (For Demo Purposes) */}
              {state.status === 'deployed' && (
                <div className="glass p-6 rounded-3xl border border-primary-500/30 bg-primary-500/5 flex items-center justify-between group overflow-hidden relative">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-primary-500/5 rounded-full blur-3xl -mr-32 -mt-32 group-hover:bg-primary-500/10 transition-colors" />
                  <div className="relative z-10">
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <Zap className="w-5 h-5 text-primary-400" />
                      Demo: Test Will Execution
                    </h3>
                    <p className="text-slate-400 text-sm mt-1">Simulate the full inheritance flow to see how beneficiaries claim assets.</p>
                  </div>
                  <button
                    onClick={() => { setView('simulate'); setSimulationStep(0); }}
                    className="relative z-10 px-8 py-3 bg-white text-slate-900 font-bold rounded-xl transition-all shadow-lg active:scale-95 flex items-center gap-2"
                  >
                    Start Demo Simulation <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {view === 'simulate' && (
          <div className="space-y-8 animate-fade-in max-w-4xl mx-auto py-10">
            <div className="text-center space-y-4">
              <h2 className="text-4xl font-black text-white">Execution Simulation</h2>
              <p className="text-slate-400">Step-by-step demonstration of the Digital Will execution lifecycle.</p>
            </div>

            <div className="relative">
              {/* Simulation Progress Bar */}
              <div className="flex justify-between mb-12 relative">
                <div className="absolute top-1/2 left-0 right-0 h-1 bg-white/5 -translate-y-1/2 z-0" />
                <div className="absolute top-1/2 left-0 h-1 bg-primary-500 -translate-y-1/2 z-0 transition-all duration-500" style={{ width: `${(simulationStep / 3) * 100}%` }} />
                {[
                  { icon: Clock, label: 'Inactivity' },
                  { icon: Zap, label: 'Trigger Event' },
                  { icon: ShieldCheck, label: 'Verification' },
                  { icon: Users, label: 'Claim Assets' }
                ].map((step, idx) => (
                  <div key={idx} className="relative z-10 flex flex-col items-center gap-3">
                    <div className={cn(
                      "w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all duration-500",
                      simulationStep >= idx ? "bg-primary-500 border-primary-400 text-white shadow-[0_0_20px_rgba(59,130,246,0.4)]" : "bg-[#0f172a] border-white/10 text-slate-500"
                    )}>
                      <step.icon className="w-6 h-6" />
                    </div>
                    <span className={cn("text-xs font-bold uppercase tracking-widest", simulationStep >= idx ? "text-white" : "text-slate-600")}>{step.label}</span>
                  </div>
                ))}
              </div>

              {/* Step Content */}
              <div className="glass p-10 rounded-[40px] border border-white/5 relative overflow-hidden min-h-[400px] flex flex-col items-center justify-center text-center">
                {simulationStep === 0 && (
                  <div className="space-y-8 animate-in fade-in zoom-in duration-500">
                    <div className="w-24 h-24 bg-white/5 rounded-full flex items-center justify-center mx-auto relative">
                      <Clock className="w-12 h-12 text-primary-400 animate-pulse" />
                      <div className="absolute inset-0 border-4 border-primary-500/20 rounded-full border-t-primary-500 animate-spin" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="text-2xl font-bold text-white">Monitoring Inactivity</h3>
                      <p className="text-slate-400 max-w-md mx-auto">The smart contract is monitoring your "Heartbeat". If no pulse is detected for 180 days, the execution phase begins.</p>
                    </div>
                    <div className="flex flex-col items-center gap-2">
                      <div className="text-4xl font-mono font-black text-white">180 <span className="text-lg text-slate-500">Days</span></div>
                      <p className="text-xs text-primary-400 font-bold uppercase tracking-widest">Time-Lock Active</p>
                    </div>
                    <button
                      onClick={() => setSimulationStep(1)}
                      className="px-8 py-4 bg-white text-slate-900 font-bold rounded-2xl hover:bg-slate-200 transition-all active:scale-95"
                    >
                      Fast-Forward 180 Days
                    </button>
                  </div>
                )}

                {simulationStep === 1 && (
                  <div className="space-y-8 animate-in fade-in zoom-in duration-500">
                    <div className="w-24 h-24 bg-yellow-500/10 rounded-full flex items-center justify-center mx-auto relative">
                      <Zap className="w-12 h-12 text-yellow-400 animate-bounce" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="text-2xl font-bold text-white">Trigger Fired!</h3>
                      <p className="text-slate-400 max-w-md mx-auto">The 180-day inactivity period has elapsed. The smart contract has automatically triggered the will execution process.</p>
                    </div>
                    <div className="p-4 bg-yellow-500/5 border border-yellow-500/20 rounded-2xl inline-block">
                      <code className="text-yellow-400 text-sm">Event: Will_Triggered(owner_address, timestamp)</code>
                    </div>
                    <button
                      onClick={() => setSimulationStep(2)}
                      className="px-8 py-4 bg-yellow-500 hover:bg-yellow-600 text-white font-bold rounded-2xl transition-all active:scale-95"
                    >
                      Verify Conditions
                    </button>
                  </div>
                )}

                {simulationStep === 2 && (
                  <div className="space-y-8 animate-in fade-in zoom-in duration-500">
                    <div className="w-24 h-24 bg-green-500/10 rounded-full flex items-center justify-center mx-auto">
                      <ShieldCheck className="w-12 h-12 text-green-400" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="text-2xl font-bold text-white">Conditions Verified</h3>
                      <p className="text-slate-400 max-w-md mx-auto">The Oracle has verified the legal status and document hashes. The assets are now ready for release to beneficiaries.</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4 w-full max-w-sm">
                      <div className="bg-white/5 p-3 rounded-xl border border-white/5 text-left">
                        <p className="text-[10px] text-slate-500 uppercase font-bold">Assets</p>
                        <p className="text-white font-bold">{state.assets.length} Validated</p>
                      </div>
                      <div className="bg-white/5 p-3 rounded-xl border border-white/5 text-left">
                        <p className="text-[10px] text-slate-500 uppercase font-bold">Documents</p>
                        <p className="text-white font-bold">Hashes Match</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setSimulationStep(3)}
                      className="px-8 py-4 bg-green-500 hover:bg-green-600 text-white font-bold rounded-2xl transition-all active:scale-95"
                    >
                      Finalize Asset Release
                    </button>
                  </div>
                )}

                {simulationStep === 3 && (
                  <div className="space-y-8 animate-in fade-in zoom-in duration-500 w-full">
                    <div className="w-24 h-24 bg-primary-500/10 rounded-full flex items-center justify-center mx-auto">
                      <Users className="w-12 h-12 text-primary-400" />
                    </div>
                    <div className="space-y-2 text-center">
                      <h3 className="text-2xl font-bold text-white">Ready for Claim</h3>
                      <p className="text-slate-400 max-w-md mx-auto">The simulation is complete. The beneficiaries can now connect their wallets and claim their inheritance.</p>
                    </div>

                    <div className="space-y-4">
                      {state.beneficiaries.map(beneficiary => (
                        <div key={beneficiary.id} className="glass p-6 rounded-2xl border border-white/10 flex items-center justify-between text-left group hover:border-primary-500/30 transition-all">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-primary-500/20 rounded-xl flex items-center justify-center font-bold text-primary-400">
                              {beneficiary.name[0]}
                            </div>
                            <div>
                              <p className="font-bold text-white">{beneficiary.name}</p>
                              <p className="text-xs text-slate-500 font-mono truncate max-w-[150px]">{beneficiary.address}</p>
                            </div>
                          </div>
                          <button
                            className="px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white text-xs font-bold rounded-lg shadow-lg shadow-primary-500/20"
                            onClick={() => {
                              alert(`Claiming assets for ${beneficiary.name}...\nTransaction Hash: 0x${Math.random().toString(16).slice(2)}`);
                              setView('dashboard');
                            }}
                          >
                            Claim {beneficiary.allocation}% Share
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => { setView('dashboard'); }}
                      className="text-slate-500 hover:text-white text-sm font-bold flex items-center gap-2 mx-auto"
                    >
                      <ArrowRight className="w-4 h-4 rotate-180" /> Back to Dashboard
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {view === 'will-type' && (
          <div className="space-y-8 animate-fade-in">
            <div>
              <h2 className="text-3xl font-bold text-white">Select Will Type</h2>
              <p className="text-slate-400">Choose the legal structure for your digital inheritance.</p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                { type: 'Simple Will', desc: 'A basic will that outlines how your digital assets will be distributed to beneficiaries.' },
                { type: 'Testamentary Trust Will', desc: 'Creates a trust that comes into effect after your passing, managing assets for beneficiaries over time.' },
                { type: 'Joint Will', desc: 'A single will created and signed by two individuals (usually spouses) to manage shared digital assets.' },
                { type: 'Mutual Will', desc: 'Two separate but identical wills where both parties agree not to change their terms without consent.' },
                { type: 'Land Transfer Will', desc: 'A specialized will type specifically for physical property and land asset transfers.' },
                { type: 'Business Succession Will', desc: 'Handles the transition of business ownership, digital shares, and operational control.' }
              ].map((will, i) => (
                <div key={i}
                  onClick={() => setState(prev => ({ ...prev, willType: will.type }))}
                  className={cn(
                    "cursor-pointer glass p-8 rounded-3xl border flex flex-col justify-between group transition-all",
                    state.willType === will.type ? "border-primary-500/30 bg-primary-500/5 shadow-[0_0_15px_rgba(59,130,246,0.15)] scale-[1.02] z-10 relative" : "border-white/5 hover:border-white/10 hover:bg-white/[0.02]"
                  )}>
                  <div className="space-y-4">
                    <div className={cn(
                      "w-14 h-14 rounded-2xl flex items-center justify-center transition-colors",
                      state.willType === will.type ? "bg-primary-500 text-white" : "bg-white/5 text-slate-500 group-hover:bg-white/10 group-hover:text-primary-400"
                    )}>
                      <FileText className="w-7 h-7" />
                    </div>
                    <h3 className={cn("text-xl font-bold transition-colors", state.willType === will.type ? "text-primary-400" : "text-white")}>{will.type}</h3>
                    <p className="text-sm text-slate-400 leading-relaxed">{will.desc}</p>

                    {state.willType === will.type && will.type === 'Land Transfer Will' && (
                      <div className="mt-4 p-4 bg-white/5 rounded-2xl border border-white/10 space-y-3 animate-in slide-in-from-top-2">
                        <p className="text-[10px] text-slate-500 uppercase font-black">Land Transfer Details</p>
                        <input
                          type="text"
                          placeholder="Survey Number / Plot ID"
                          className="w-full bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-primary-500"
                        />
                        <input
                          type="text"
                          placeholder="Registry Number"
                          className="w-full bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-primary-500"
                        />
                        <textarea
                          placeholder="Location Description"
                          className="w-full bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white h-16 outline-none focus:border-primary-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-8 pt-6 border-t border-white/5 flex items-center justify-between">
                    {state.willType === will.type ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setView('document');
                        }}
                        className="flex items-center gap-2 text-white bg-primary-500 px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-primary-500/25 hover:bg-primary-600 transition-all active:scale-95"
                      >
                        <FileSignature className="w-4 h-4" /> Go to Document
                      </button>
                    ) : (
                      <div className="text-sm font-bold text-slate-500 group-hover:text-white flex items-center gap-2 transition-colors">
                        Select Plan <ArrowRight className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-4">
              <button
                onClick={() => setView('document')}
                className="px-8 py-4 bg-primary-500 hover:bg-primary-600 text-white font-bold rounded-2xl flex items-center gap-3 transition-all shadow-lg shadow-primary-500/20"
              >
                Continue to Document <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {view === 'document' && (
          <DocumentUpload userAddress={userAddress || "0xDummyWallet"}
            setView={setView}
            onUploadSuccess={(results) => {
              setState(prev => ({
                ...prev,
                documentData: {
                  ...prev.documentData,
                  uploadedDocuments: results
                }
              }));
            }}
          />
        )}

        {view === 'assets' && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-3xl font-bold text-white">Asset Management</h2>
                <p className="text-slate-400">Register and manage your digital and physical assets.</p>
              </div>
              <button
                onClick={() => setIsAddAssetOpen(true)}
                className="bg-white text-slate-900 px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors"
                style={{ display: isAddAssetOpen ? 'none' : 'flex' }}
              >
                <Plus className="w-5 h-5" /> Add Asset
              </button>
            </div>

            {isAddAssetOpen && (
              <div className="glass p-8 rounded-3xl border border-white/5 space-y-6 relative">
                <div className="space-y-1">
                  <h3 className="text-xl font-bold text-white">Add New Asset</h3>
                  <p className="text-sm font-bold text-white">Classification</p>
                </div>

                <div className="grid md:grid-cols-2 gap-8 relative z-50">
                  {/* LEFT COLUMN */}
                  <div className="space-y-6 relative">
                    <div className="space-y-2 relative">
                      <label className="text-xs font-medium text-slate-300">Asset Type</label>
                      <div
                        className="w-full bg-[#1e293b]/50 border border-white/10 rounded-xl px-4 py-3 cursor-pointer flex justify-between items-center hover:border-white/20 transition-colors"
                        onClick={() => {
                          setIsAssetTypeOpen(!isAssetTypeOpen);
                          setIsAssetPurposeOpen(false);
                        }}
                      >
                        <span className="text-sm font-medium text-slate-300">{newAsset.type}</span>
                        <ChevronRight className={cn("w-4 h-4 text-slate-400 transition-transform", isAssetTypeOpen ? "rotate-270" : "rotate-90")} />
                      </div>

                      {isAssetTypeOpen && (
                        <>
                          <div className="fixed inset-0 z-40" onClick={() => setIsAssetTypeOpen(false)}></div>
                          <div className="absolute top-[100%] left-0 w-full md:w-[400px] mt-2 bg-[#1e293b] border border-white/10 rounded-2xl shadow-2xl z-50 p-4 grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <h4 className="text-xs font-medium text-slate-300 mb-2 px-3">Tangible Assets</h4>
                              {['Real Estate', 'Gold', 'Vehicles', 'Hardware Wallets'].map(item => (
                                <div
                                  key={item}
                                  onClick={() => {
                                    setNewAsset({ ...newAsset, type: item, existence: 'tangible' });
                                    setIsAssetTypeOpen(false);
                                  }}
                                  className={cn("px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors flex justify-between items-center", newAsset.type === item ? "bg-[#5C4532] text-[#e6cda3]" : "text-white hover:bg-white/5")}
                                >
                                  {item}
                                  {newAsset.type === item && <Check className="w-4 h-4" />}
                                </div>
                              ))}
                            </div>
                            <div className="space-y-2">
                              <h4 className="text-xs font-medium text-slate-300 mb-2 px-3">Intangible Assets</h4>
                              {['Crypto', 'NFTs', 'Intellectual Property', 'Patents', 'Software Licenses'].map(item => (
                                <div
                                  key={item}
                                  onClick={() => {
                                    setNewAsset({ ...newAsset, type: item, existence: 'intangible' });
                                    setIsAssetTypeOpen(false);
                                  }}
                                  className={cn("px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors flex justify-between items-center", newAsset.type === item ? "bg-[#5C4532] text-[#e6cda3]" : "text-white hover:bg-white/5")}
                                >
                                  {item}
                                  {newAsset.type === item && <Check className="w-4 h-4" />}
                                </div>
                              ))}
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="space-y-2 relative">
                      <div
                        className="w-full bg-[#1e293b]/50 border border-white/10 rounded-xl px-4 py-3 cursor-pointer flex justify-between items-center hover:border-white/20 transition-colors"
                        onClick={() => {
                          setIsAssetPurposeOpen(!isAssetPurposeOpen);
                          setIsAssetTypeOpen(false);
                        }}
                      >
                        <span className="text-sm font-medium text-slate-500">
                          {newAsset.usage === 'operating' ? 'Operating Asset' : newAsset.usage === 'non-operating' ? 'Non-Operating Asset' : 'Asset Purpose'}
                        </span>
                        <ChevronRight className={cn("w-4 h-4 text-slate-400 transition-transform", isAssetPurposeOpen ? "rotate-270" : "rotate-90")} />
                      </div>

                      {isAssetPurposeOpen && (
                        <>
                          <div className="fixed inset-0 z-40" onClick={() => setIsAssetPurposeOpen(false)}></div>
                          <div className="absolute top-[100%] left-0 w-full mt-2 bg-[#1e293b] border border-white/10 rounded-xl shadow-2xl z-50 p-2 space-y-1">
                            <div
                              onClick={() => { setNewAsset({ ...newAsset, usage: 'operating' }); setIsAssetPurposeOpen(false); }}
                              className={cn("px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors flex justify-between items-center", newAsset.usage === 'operating' ? "bg-[#5C4532] text-[#e6cda3]" : "text-white hover:bg-white/5")}
                            >
                              Operating Asset
                            </div>
                            <div
                              onClick={() => { setNewAsset({ ...newAsset, usage: 'non-operating' }); setIsAssetPurposeOpen(false); }}
                              className={cn("px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors flex justify-between items-center", newAsset.usage === 'non-operating' ? "bg-[#5C4532] text-[#e6cda3]" : "text-white hover:bg-white/5")}
                            >
                              Non-Operating Asset
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* RIGHT COLUMN */}
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-300">Asset Name</label>
                      <input
                        type="text"
                        placeholder="e.g. HDFC Savings"
                        className="w-full bg-[#1e293b]/50 border border-white/10 rounded-xl px-4 py-3 outline-none focus:border-white/20 transition-colors text-white text-sm placeholder:text-slate-500"
                        value={newAsset.name}
                        onChange={e => setNewAsset({ ...newAsset, name: e.target.value })}
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-300">Convertibility / Liquidity</label>
                      <div className="flex p-1 bg-transparent rounded-xl border border-white/10 gap-1">
                        <button
                          onClick={() => setNewAsset({ ...newAsset, liquidity: 'current' })}
                          className={cn(
                            "flex-1 py-2 text-sm font-medium rounded-lg transition-all",
                            newAsset.liquidity === 'current'
                              ? "bg-[#5C4532] text-[#e6cda3]"
                              : "text-slate-400 hover:text-white"
                          )}
                        >
                          [ Short-term / Current ]
                        </button>
                        <button
                          onClick={() => setNewAsset({ ...newAsset, liquidity: 'fixed' })}
                          className={cn(
                            "flex-1 py-2 text-sm font-medium rounded-lg transition-all",
                            newAsset.liquidity === 'fixed'
                              ? "bg-[#5C4532] text-[#e6cda3]"
                              : "text-slate-400 hover:text-white"
                          )}
                        >
                          [ Long-term / Fixed ]
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4 pt-2">
                      <div className="space-y-1">
                        <h4 className="text-sm font-bold text-white">Asset Details</h4>
                      </div>

                      <input
                        type="text"
                        placeholder="Enter asset address or specific details..."
                        className="w-full bg-[#1e293b]/50 border border-white/10 rounded-xl px-4 py-3 outline-none focus:border-white/20 transition-colors text-white text-sm"
                        value={newAsset.address}
                        onChange={e => setNewAsset({ ...newAsset, address: e.target.value })}
                      />

                      <div className="flex justify-between items-end pt-2">
                        <div className="space-y-1">
                          <h4 className="text-sm font-bold text-white">Operations</h4>
                          <p className="text-xs text-slate-500">These form are secure details.</p>
                        </div>
                        <div className="flex gap-3">
                          <button
                            onClick={() => setIsAddAssetOpen(false)}
                            className="px-6 py-2.5 rounded-xl border border-white/10 text-white hover:bg-white/5 text-sm font-medium transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => {
                              addAsset();
                              setIsAddAssetOpen(false);
                            }}
                            className="bg-white text-slate-900 px-6 py-2.5 rounded-xl text-sm font-bold hover:bg-slate-200 transition-colors"
                          >
                            Save Asset
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {state.assets.map(asset => (
                <div key={asset.id} className="glass p-6 rounded-3xl border border-white/5 hover:border-white/10 transition-colors group flex flex-col justify-between">
                  <div className="flex justify-between items-start mb-6">
                    <div className="w-12 h-12 bg-white/5 rounded-xl flex items-center justify-center">
                      {(asset.type === 'Crypto' || asset.type === 'Hardware Wallets') ? <Wallet className="text-slate-300 w-5 h-5" /> : asset.type === 'Real Estate' ? <Building className="text-slate-300 w-5 h-5" /> : asset.type === 'document' ? <FileText className="text-slate-300 w-5 h-5" /> : <Landmark className="text-slate-300 w-5 h-5" />}
                    </div>
                    <div className="flex gap-2">
                      <span className={cn(
                        "text-[10px] px-2 py-0.5 rounded-md border uppercase tracking-tighter font-bold",
                        asset.existence === 'tangible' ? "bg-orange-500/10 text-orange-400 border-orange-500/20" : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                      )}>
                        {asset.existence === 'tangible' ? 'Physical' : 'Digital'}
                      </span>
                      <button onClick={() => removeAsset(asset.id)} className="text-slate-500 hover:text-red-400 transition-colors">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <span className={cn(
                        "text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10 uppercase font-black"
                      )}>
                        {asset.liquidity}
                      </span>
                      <span className={cn(
                        "text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10 uppercase font-black"
                      )}>
                        {asset.usage}
                      </span>
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-lg">{asset.name || 'Unnamed Asset'}</h4>
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">
                        {(asset.type || '').replace('-', ' ')}
                      </p>
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">Details</span>
                        <span className="font-medium text-white truncate max-w-[200px]" title={asset.address || ''}>{asset.address || 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {view === 'beneficiaries' && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-3xl font-bold text-white">Beneficiaries</h2>
                <p className="text-slate-400">Assign who will receive your assets and in what proportion</p>
              </div>
              <div className={cn(
                "px-6 py-3 rounded-2xl font-bold flex items-center gap-3",
                totalAllocation === 100 ? "bg-green-500/10 text-green-400 border border-green-500/20" : "bg-red-500/10 text-red-400 border border-red-500/20"
              )}>
                Total: {totalAllocation}% / 100%
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              <div className="md:col-span-2 space-y-4">
                {state.beneficiaries.map(beneficiary => (
                  <div key={beneficiary.id} className="glass p-8 rounded-3xl border border-white/5 flex items-center justify-between">
                    <div className="flex items-center gap-5">
                      <div className="w-14 h-14 bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl flex items-center justify-center font-bold text-2xl text-white shadow-lg">
                        {(beneficiary.name || 'U')[0]}
                      </div>
                      <div>
                        <h4 className="text-xl font-bold text-white flex items-center gap-2">
                          {beneficiary.name || 'Unnamed Beneficiary'}
                          {beneficiary.zkpEnabled && (
                            <span className="flex items-center gap-1 text-[10px] bg-green-500/10 text-green-400 px-2 py-0.5 rounded-full border border-green-500/20 uppercase tracking-widest font-bold">
                              <Lock className="w-3 h-3" /> ZKP Protected
                            </span>
                          )}
                        </h4>
                        <p className="text-sm font-mono text-slate-500 truncate">
                          {beneficiary.zkpEnabled ? '0x***...*** (Hidden via ZKP)' : beneficiary.address}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-8">
                      <div className="text-right">
                        <p className="text-3xl font-bold text-white">{beneficiary.allocation}%</p>
                        <p className="text-xs text-slate-500 uppercase tracking-widest">Share</p>
                      </div>
                      <button onClick={() => removeBeneficiary(beneficiary.id)} className="p-2 text-slate-500 hover:text-red-400 transition-colors">
                        <Trash2 className="w-6 h-6" />
                      </button>
                    </div>
                  </div>
                ))}

                {state.beneficiaries.length === 0 && (
                  <div className="text-center py-20 bg-white/5 border-2 border-dashed border-white/10 rounded-3xl">
                    <Users className="w-12 h-12 text-slate-600 mx-auto mb-4" />
                    <p className="text-slate-400">No beneficiaries assigned yet.</p>
                  </div>
                )}
              </div>

              <div className="glass p-6 rounded-3xl border border-white/5 h-fit space-y-6">
                <h3 className="font-bold text-white">Add Beneficiary</h3>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase">Full Name</label>
                    <input
                      type="text"
                      placeholder="e.g. John Doe"
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 outline-none focus:border-primary-500 transition-colors text-white"
                      value={newBeneficiary.name}
                      onChange={e => setNewBeneficiary({ ...newBeneficiary, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase">Wallet Address</label>
                    <input
                      type="text"
                      placeholder="0x..."
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 outline-none focus:border-primary-500 transition-colors text-white font-mono"
                      value={newBeneficiary.address}
                      onChange={e => setNewBeneficiary({ ...newBeneficiary, address: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase">Allocation %</label>
                    <input
                      type="number"
                      placeholder="25"
                      max="100"
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 outline-none focus:border-primary-500 transition-colors text-white"
                      value={newBeneficiary.allocation || ''}
                      onChange={e => setNewBeneficiary({ ...newBeneficiary, allocation: parseInt(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="flex items-start gap-4 p-4 bg-white/5 border border-white/10 rounded-xl">
                    <input
                      type="checkbox"
                      id="zkpEnabled"
                      className="w-5 h-5 mt-1 cursor-pointer bg-white/5 border border-white/10 rounded text-primary-500 focus:ring-primary-500"
                      checked={newBeneficiary.zkpEnabled || false}
                      onChange={e => setNewBeneficiary({ ...newBeneficiary, zkpEnabled: e.target.checked })}
                    />
                    <div>
                      <label htmlFor="zkpEnabled" className="text-sm font-bold text-white flex items-center gap-2 cursor-pointer">
                        <Lock className="w-4 h-4 text-green-400" /> Enable On-Chain Privacy (ZKP)
                      </label>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">Keep beneficiary identity and wallet address completely hidden on-chain until the moment of execution using Zero-Knowledge Proofs.</p>
                    </div>
                  </div>
                  <button
                    onClick={addBeneficiary}
                    className="w-full py-4 bg-primary-500 hover:bg-primary-600 text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors"
                  >
                    <Plus className="w-5 h-5" /> Add Beneficiary
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {view === 'triggers' && (
          <div className="space-y-8 animate-fade-in">
            <div>
              <h2 className="text-3xl font-bold text-white">Execution Triggers</h2>
              <p className="text-slate-400">Define the conditions that will trigger the smart contract execution</p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                {
                  type: 'time-lock',
                  title: 'Time-Lock / Inactivity',
                  desc: 'Executes if no "Pulse" transaction is received from your wallet within the allotted time.',
                  icon: Clock,
                  active: state.triggers.some(t => t.type === 'time-lock'),
                  config: '180 Days (Heartbeat)'
                },
                {
                  type: 'oracle',
                  title: 'Oracle Verification',
                  desc: 'Executes upon automated confirmation from a government registry.',
                  icon: ShieldCheck,
                  active: state.triggers.some(t => t.type === 'oracle'),
                  config: 'Verified Certificate'
                },
                {
                  type: 'multi-sig',
                  title: 'Multi-Sig Approval',
                  desc: 'Requires 2/3 trusted contacts to confirm the trigger manually.',
                  icon: Users,
                  active: state.triggers.some(t => t.type === 'multi-sig'),
                  config: '3 Witnesses set'
                },
                {
                  type: 'conditional-rules',
                  title: 'Conditional Distribution',
                  desc: 'Define rules for how and when beneficiaries receive assets (e.g. Age-based, Milestones).',
                  icon: GitBranch,
                  active: state.triggers.some(t => t.type === 'conditional-rules'),
                  config: `Configured: ${state.rules?.length || 0} Rules Active`
                },
                {
                  type: 'dispute-resolution',
                  title: 'Dispute & Legal Override',
                  desc: 'Allows beneficiaries or authorities to pause execution and resolve conflicts.',
                  icon: Scale,
                  active: state.triggers.some(t => t.type === 'dispute-resolution'),
                  config: 'Enabled: 14-Day Protection Window',
                  colorTheme: 'red'
                }
              ].map((trigger, i) => (
                <div key={i} className={cn(
                  "glass p-8 rounded-3xl border flex flex-col justify-between group transition-all",
                  trigger.active
                    ? (trigger.colorTheme === 'red' ? "border-red-500/30 bg-red-500/5 shadow-[0_0_20px_rgba(239,68,68,0.1)]" : "border-primary-500/30 bg-primary-500/5")
                    : "border-white/5 hover:border-white/10"
                )}>
                  <div className="space-y-4">
                    <div className={cn(
                      "w-14 h-14 rounded-2xl flex items-center justify-center transition-colors",
                      trigger.active
                        ? (trigger.colorTheme === 'red' ? "bg-red-500 text-white" : "bg-primary-500 text-white")
                        : "bg-white/5 text-slate-500 group-hover:bg-white/10"
                    )}>
                      <trigger.icon className="w-7 h-7" />
                    </div>
                    <h3 className="text-xl font-bold text-white">{trigger.title}</h3>
                    <p className="text-sm text-slate-400 leading-relaxed">{trigger.desc}</p>
                  </div>

                  <div className="mt-8 pt-6 border-t border-white/5 flex items-center justify-between">
                    {trigger.active ? (
                      <>
                        <div className={cn("flex items-center gap-2 text-sm font-bold truncate", trigger.colorTheme === 'red' ? "text-red-400" : "text-primary-400")} title={trigger.config}>
                          {trigger.colorTheme === 'red' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                          <span className="truncate">{trigger.config}</span>
                        </div>
                        <button
                          onClick={() => {
                            if (trigger.type === 'conditional-rules' || trigger.type === 'dispute-resolution') {
                              setActiveModal(trigger.type);
                            } else {
                              alert(`Opening settings modal for: ${trigger.title}...\n(Feature currently in development)`);
                            }
                          }}
                          className={cn("text-xs font-bold px-3 py-1.5 rounded-lg transition-all ml-2 shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100", trigger.colorTheme === 'red' ? "bg-red-500/10 text-red-400 hover:bg-red-500/20" : "bg-primary-500/10 text-primary-400 hover:bg-primary-500/20")}
                        >
                          Manage
                        </button>
                      </>
                    ) : (
                      <button className="text-sm font-bold text-slate-400 hover:text-white flex items-center gap-2">
                        Configure Now <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-primary-500/5 border border-primary-500/20 p-8 rounded-3xl space-y-4">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-primary-400" />
                Trigger Safety Mechanism
              </h3>
              <p className="text-slate-400 text-sm leading-relaxed max-w-3xl">
                To prevent accidental execution, the system will send multiple "Proof of Life" notifications to your connected devices before
                initiating any transfer. You can cancel the execution at any time or reset the timer by simply initiating a blockchain transaction.
              </p>
            </div>
          </div>
        )}

        {view === 'deploy' && (() => {
          const isWillTypeDone = !!state.willType;
          const isAssetsBeneficiariesDone = state.assets.length > 0 && state.beneficiaries.length > 0 && totalAllocation === 100;
          const areSecurityChecksDone = blockingFindings.length === 0;

          const completedStepsCount = [isWillTypeDone, isDocumentsDone, isAssetsBeneficiariesDone, areSecurityChecksDone].filter(Boolean).length;
          const progressPercentage = (completedStepsCount / 4) * 100;

          return (
            <div className="max-w-3xl mx-auto space-y-10 py-8 animate-fade-in">
              <div className="text-center space-y-4">
                <div className="w-20 h-20 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto border border-blue-500/20">
                  <Activity className="w-10 h-10 text-blue-400" />
                </div>
                <h2 className="text-4xl font-bold text-white">Deployment Dashboard</h2>
                <p className="text-slate-400">Complete all required steps to secure your digital will on the blockchain.</p>
              </div>

              {/* Progress Bar */}
              <div className="glass p-8 rounded-3xl border border-white/5 space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-bold text-white text-lg">Overall Readiness</span>
                  <span className="text-primary-400 font-bold text-lg">{Math.round(progressPercentage)}%</span>
                </div>
                <div className="w-full h-4 bg-white/5 rounded-full overflow-hidden border border-white/5">
                  <div
                    className="h-full bg-gradient-to-r from-primary-500 to-blue-400 transition-all duration-700 ease-out shadow-[0_0_15px_rgba(59,130,246,0.5)]"
                    style={{ width: `${progressPercentage}%` }}
                  ></div>
                </div>
              </div>

              {/* Completion Status List */}
              <div className="space-y-4">
                <div className={cn("glass p-6 rounded-2xl border flex items-center justify-between transition-colors", isWillTypeDone ? "border-green-500/30 bg-green-500/5 shadow-[0_0_15px_rgba(34,197,94,0.05)]" : "border-white/5")}>
                  <div className="flex items-center gap-5">
                    <div className={cn("w-12 h-12 rounded-full flex items-center justify-center", isWillTypeDone ? "bg-green-500/20 text-green-400" : "bg-white/5 text-slate-500")}>
                      <FileText className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-lg">1. Will Type</h4>
                      <p className="text-sm text-slate-400">{isWillTypeDone ? `Selected: ${state.willType}` : "Not selected yet"}</p>
                    </div>
                  </div>
                  {isWillTypeDone ? <CheckCircle2 className="w-8 h-8 text-green-400" /> : <button onClick={() => setView('will-type')} className="text-sm font-bold text-primary-400 hover:underline">Review</button>}
                </div>

                <div className={cn("glass p-6 rounded-2xl border flex items-center justify-between transition-colors", isDocumentsDone ? "border-green-500/30 bg-green-500/5 shadow-[0_0_15px_rgba(34,197,94,0.05)]" : "border-white/5")}>
                  <div className="flex items-center gap-5">
                    <div className={cn("w-12 h-12 rounded-full flex items-center justify-center", isDocumentsDone ? "bg-green-500/20 text-green-400" : "bg-white/5 text-slate-500")}>
                      <FileSignature className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-lg">2. Documents</h4>
                      <p className="text-sm text-slate-400">{isDocumentsDone ? "Details filled or document uploaded" : "Missing required document details"}</p>
                    </div>
                  </div>
                  {isDocumentsDone ? <CheckCircle2 className="w-8 h-8 text-green-400" /> : <button onClick={() => setView('document')} className="text-sm font-bold text-primary-400 hover:underline">Complete</button>}
                </div>

                <div className={cn("glass p-6 rounded-2xl border flex items-center justify-between transition-colors", isAssetsBeneficiariesDone ? "border-green-500/30 bg-green-500/5 shadow-[0_0_15px_rgba(34,197,94,0.05)]" : "border-white/5")}>
                  <div className="flex items-center gap-5">
                    <div className={cn("w-12 h-12 rounded-full flex items-center justify-center", isAssetsBeneficiariesDone ? "bg-green-500/20 text-green-400" : "bg-white/5 text-slate-500")}>
                      <Coins className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-lg">3. Assets & Beneficiaries</h4>
                      <p className="text-sm text-slate-400">{isAssetsBeneficiariesDone ? "Registered and fully allocated (100%)" : "Requires assets and 100% allocation"}</p>
                    </div>
                  </div>
                  {isAssetsBeneficiariesDone ? <CheckCircle2 className="w-8 h-8 text-green-400" /> : <button onClick={() => setView('assets')} className="text-sm font-bold text-primary-400 hover:underline">Complete</button>}
                </div>

                <div className={cn("glass p-6 rounded-2xl border flex items-center justify-between transition-colors", areSecurityChecksDone ? "border-green-500/30 bg-green-500/5 shadow-[0_0_15px_rgba(34,197,94,0.05)]" : "border-red-500/30 bg-red-500/5")}>
                  <div className="flex items-center gap-5">
                    <div className={cn("w-12 h-12 rounded-full flex items-center justify-center", areSecurityChecksDone ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400")}>
                      <ShieldAlert className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-lg">4. Security Gate</h4>
                      <p className="text-sm text-slate-400">{areSecurityChecksDone ? `Security score ${securityScore}/100` : `${blockingFindings.length} blocking issue(s) require attention`}</p>
                    </div>
                  </div>
                  {areSecurityChecksDone ? <CheckCircle2 className="w-8 h-8 text-green-400" /> : <button onClick={() => setView('security')} className="text-sm font-bold text-red-400 hover:underline">Review</button>}
                </div>
              </div>

              {/* Deploy Action */}
              <div className="pt-6">
                <button
                  onClick={handleDeploy}
                  disabled={!isReadyToDeploy || state.status === 'executed' || state.status === 'deployed' || state.status === 'deploying'}
                  className={cn(
                    "group relative w-full py-6 text-white font-black text-xl rounded-3xl transition-all",
                    state.status === 'executed' ? "bg-green-500 shadow-[0_0_30px_rgba(34,197,94,0.4)]" : state.status === 'deployed' ? "bg-white/10 border border-white/20 text-slate-300 cursor-default" : state.status === 'deploying' ? "bg-primary-500/50 cursor-wait" : isReadyToDeploy ? "bg-primary-500 hover:bg-primary-600 shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:shadow-[0_0_40px_rgba(59,130,246,0.4)] active:scale-[0.98]" : "bg-white/5 text-slate-500 cursor-not-allowed border border-white/10"
                  )}
                >
                  {state.status === 'executed' ? (
                    <span className="flex items-center justify-center gap-3"><CheckCircle2 className="w-6 h-6" /> Will Executed</span>
                  ) : state.status === 'deployed' ? (
                    <div className="space-y-1">
                      <span className="flex items-center justify-center gap-3"><ShieldCheck className="w-6 h-6" /> Modular System Deployed</span>
                      <p className="text-[10px] text-primary-400 font-mono opacity-80">Hash: {state.txHash}</p>
                    </div>
                  ) : state.status === 'deploying' ? (
                    <span className="flex items-center justify-center gap-3"><Activity className="w-6 h-6 animate-spin" /> Deploying 3 Modular Contracts...</span>
                  ) : (
                    <span className="flex items-center justify-center gap-3"><Zap className="w-6 h-6" /> Deploy Modular Will System</span>
                  )}
                  {isReadyToDeploy && state.status === 'draft' && <div className="absolute inset-0 bg-primary-400 blur-xl opacity-0 group-hover:opacity-20 transition-opacity rounded-3xl"></div>}
                </button>

                {!isReadyToDeploy && (
                  <p className="text-center text-sm text-slate-500 mt-4 flex items-center justify-center gap-2">
                    <AlertCircle className="w-4 h-4" /> Please complete all steps above to enable deployment
                  </p>
                )}
              </div>
            </div>
          );
        })()}
      </main>

      {/* Settings Modal */}
      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in">
          <div className="glass w-full max-w-2xl rounded-3xl border border-white/10 shadow-2xl flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-white/10 flex justify-between items-center bg-white/5 rounded-t-3xl">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                {activeModal === 'conditional-rules' && <><GitBranch className="w-5 h-5 text-primary-400" /> Conditional Distribution Rules</>}
                {activeModal === 'dispute-resolution' && <><Scale className="w-5 h-5 text-red-400" /> Dispute & Legal Override Config</>}
                {activeModal === 'deployment-success' && <><ShieldCheck className="w-5 h-5 text-green-400" /> Deployment Overview</>}
              </h3>
              <button onClick={() => setActiveModal(null)} className="text-slate-400 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {activeModal === 'conditional-rules' && (
                <>
                  <div className="flex gap-3 text-slate-400 text-sm bg-white/5 p-4 rounded-xl border border-white/5">
                    <Activity className="w-5 h-5 flex-shrink-0 text-primary-400" />
                    <p>Build logic trees to define exactly how your beneficiaries receive assets. Rules execute sequentially when the main inheritance trigger fires.</p>
                  </div>

                  <div className="space-y-4">
                    {(state.rules || []).map((rule, idx) => (
                      <div key={rule.id} className="p-4 border border-white/10 rounded-2xl bg-white/5 space-y-4 relative group hover:border-white/20 transition-colors">
                        <button
                          onClick={() => setState(prev => ({ ...prev, rules: prev.rules?.filter(r => r.id !== rule.id) }))}
                          className="absolute top-4 right-4 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity hover:text-red-400">
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <div className="flex flex-col gap-3">
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-bold text-primary-400 bg-primary-500/10 px-2 py-1 rounded uppercase">If</span>
                            <select
                              value={rule.type}
                              onChange={(e) => {
                                const newRules = [...(state.rules || [])];
                                newRules[idx].type = e.target.value;
                                setState(prev => ({ ...prev, rules: newRules }));
                              }}
                              className="bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-primary-500">
                              <option>Beneficiary Age</option>
                              <option>Time Passed</option>
                              <option>Milestone Met</option>
                            </select>
                            <select
                              value={rule.operator}
                              onChange={(e) => {
                                const newRules = [...(state.rules || [])];
                                newRules[idx].operator = e.target.value;
                                setState(prev => ({ ...prev, rules: newRules }));
                              }}
                              className="bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none w-20 focus:border-primary-500">
                              <option>&gt;=</option>
                              <option>&lt;=</option>
                              <option>==</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Value (e.g. 25)"
                              value={rule.value}
                              onChange={(e) => {
                                const newRules = [...(state.rules || [])];
                                newRules[idx].value = e.target.value;
                                setState(prev => ({ ...prev, rules: newRules }));
                              }}
                              className="bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none w-full focus:border-primary-500" />
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-bold text-green-400 bg-green-500/10 px-2 py-1 rounded uppercase">Then</span>
                            <span className="text-sm text-slate-300">Release Funds</span>
                            <input
                              type="text"
                              placeholder="%"
                              value={rule.release}
                              onChange={(e) => {
                                const newRules = [...(state.rules || [])];
                                newRules[idx].release = e.target.value;
                                setState(prev => ({ ...prev, rules: newRules }));
                              }}
                              className="bg-[#0f172a] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none w-24 ml-auto focus:border-green-500" />
                            <span className="text-sm text-slate-500">%</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    onClick={() => {
                      const newRule = { id: Date.now().toString(), type: 'Beneficiary Age', operator: '>=', value: '25', release: '50' };
                      setState(prev => ({ ...prev, rules: [...(prev.rules || []), newRule] }));
                    }}
                    className="w-full py-4 border-2 border-dashed border-white/10 hover:border-primary-500/50 hover:bg-white/5 text-slate-300 font-bold rounded-2xl transition-all flex items-center justify-center gap-2">
                    <Plus className="w-5 h-5" /> Add Distribution Rule
                  </button>
                </>
              )}

              {activeModal === 'dispute-resolution' && (
                <>
                  <div className="flex gap-3 text-slate-400 text-sm bg-red-500/5 p-4 rounded-xl border border-red-500/20">
                    <AlertCircle className="w-5 h-5 flex-shrink-0 text-red-400" />
                    <p>Configure emergency pauses and override mechanisms to prevent fraudulent or contested inheritance executions.</p>
                  </div>
                  <div className="space-y-6 mt-4">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-500 uppercase">Cooling Period / Dispute Window</label>
                      <select className="w-full bg-[#0f172a] border border-white/10 rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-red-500">
                        <option>7 Days</option>
                        <option selected>14 Days (Recommended)</option>
                        <option>30 Days</option>
                        <option>None (Immediate Execution)</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-500 uppercase">Arbitration Method</label>
                      <select className="w-full bg-[#0f172a] border border-white/10 rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-red-500">
                        <option>Legal Authority Override (Oracle)</option>
                        <option selected>Multi-Sig Panel (Trusted Contacts)</option>
                        <option>DAO Consensus (Advanced)</option>
                      </select>
                    </div>
                    <div className="flex items-start gap-4 p-4 bg-red-500/5 border border-red-500/20 rounded-xl mt-4">
                      <input type="checkbox" defaultChecked id="freeze" className="w-5 h-5 mt-1 cursor-pointer bg-white/5 border border-white/10 rounded text-red-500 focus:ring-red-500" />
                      <div>
                        <label htmlFor="freeze" className="text-sm font-bold text-white flex items-center gap-2 cursor-pointer">
                          Enable Emergency Freeze
                        </label>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">If suspicious activity is detected by your arbitration method, automatically pause all execution logic until further notice.</p>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeModal === 'deployment-success' && (
                <div className="space-y-6 text-center py-4">
                  <div className="w-20 h-20 bg-green-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                    <CheckCircle2 className="w-12 h-12 text-green-400" />
                  </div>
                  <h3 className="text-2xl font-bold text-white">System Deployed Successfully!</h3>
                  <p className="text-slate-400">Your modular inheritance system is now live on the blockchain.</p>

                  <div className="grid gap-3 text-left mt-8">
                    <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between gap-4">
                      <span className="text-xs text-slate-500 font-bold uppercase shrink-0">Main System (WillSys)</span>
                      <span className="text-xs font-mono text-primary-400 truncate">{CONTRACT_ADDRESSES.willSys}</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between gap-4">
                      <span className="text-xs text-slate-500 font-bold uppercase shrink-0">Asset Manager</span>
                      <span className="text-xs font-mono text-primary-400 truncate">{CONTRACT_ADDRESSES.assetManager}</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between gap-4">
                      <span className="text-xs text-slate-500 font-bold uppercase shrink-0">Beneficiary Manager</span>
                      <span className="text-xs font-mono text-primary-400 truncate">{CONTRACT_ADDRESSES.beneficiaryManager}</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between gap-4">
                      <span className="text-xs text-slate-500 font-bold uppercase shrink-0">Digital Will Core</span>
                      <span className="text-xs font-mono text-primary-400 truncate">{CONTRACT_ADDRESSES.digitalWill}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 border-t border-white/10 bg-white/5 rounded-b-3xl flex justify-end gap-4">
              <button onClick={() => setActiveModal(null)} className="px-6 py-2.5 rounded-xl border border-white/10 text-white hover:bg-white/10 transition-colors font-medium">Cancel</button>
              <button onClick={() => setActiveModal(null)} className={cn("px-6 py-2.5 rounded-xl text-white font-bold transition-transform hover:scale-[1.02] shadow-lg", activeModal === 'dispute-resolution' ? "bg-red-500 hover:bg-red-600 shadow-red-500/20" : activeModal === 'deployment-success' ? "bg-green-500 hover:bg-green-600 shadow-green-500/20" : "bg-primary-500 hover:bg-primary-600 shadow-primary-500/20")}>
                {activeModal === 'deployment-success' ? 'Got it!' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
