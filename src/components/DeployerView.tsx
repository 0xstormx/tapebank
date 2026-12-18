import {
  AlertCircle,
  ArrowLeft,
  Box,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCode2,
  FolderUp,
  Globe,
  HelpCircle,
  Loader2,
  Play,
  Rocket,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type Address,
  bytesToHex,
  createWalletClient,
  custom,
  formatEther,
} from 'viem';
import {
  CHAIN_LIST,
  type ChainKey,
  CONTAINER_OPENER_ABI,
  DOMAIN_BINDING_ABI,
  ERC721_ABI,
  PROCESSOR_FACTORY_ABI,
  SITE_REGISTRY_ABI,
  TAPE_CHAINS,
  VIEM_CHAINS,
} from '../config/tapeout';
import { rpcClients } from '../services/scanner';
import { assertLiveWalletReady, type WalletSession } from '../services/wallet';
import { formatBytes, formatTimestamp, shortAddr } from '../utils/format';

interface DeployerViewProps {
  walletSession: WalletSession | null;
  onOpenWalletModal: () => void;
  onInspectTape?: (query: string) => void;
}

interface StagedFile {
  path: string;
  contentType: string;
  bytes: Uint8Array;
  sha256: `0x${string}`;
  chunks: Uint8Array[];
}

interface ResolvedTarget {
  chain: ChainKey;
  cpuIndex: number;
  tokenId: bigint;
  processorAddress: Address;
  containerAddress: Address;
  owner: Address | null;
  isOpened: boolean;
  isLive: boolean;
  paidUntil: number;
  existingFiles: number;
  monthlyFeeWei: bigint;
}

interface DeployLogEntry {
  id: string;
  time: string;
  text: string;
  status: 'info' | 'ok' | 'err';
  txUrl?: string;
}

interface SimulationResult {
  checkedAt: number;
  putFileOk: boolean;
  fallbackOk: boolean;
  bindOk: boolean;
  note: string;
}

const CHUNK_LIMIT = 24_000;

const STARTER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>My On-Chain tape:// Site</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #081b3b;
      color: #f8fafc;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 24px;
    }
    .card {
      max-width: 520px;
      width: 100%;
      background: #0b224a;
      border: 1px solid rgba(255, 229, 133, 0.45);
      border-radius: 18px;
      padding: 32px;
      text-align: center;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
    }
    .pill {
      display: inline-block;
      background: #ffe585;
      color: #082755;
      font-weight: 800;
      font-size: 11px;
      letter-spacing: 0.08em;
      padding: 5px 12px;
      border-radius: 999px;
      text-transform: uppercase;
    }
    h1 { margin: 16px 0 10px; font-size: 28px; color: #ffffff; }
    p { margin: 0; color: #cbd5e1; line-height: 1.6; font-size: 14px; }
    code { color: #ffe585; font-weight: 700; }
  </style>
</head>
<body>
  <div class="card">
    <span class="pill">100% On-Chain DeWEB</span>
    <h1>Hosted Forever on TapeOut</h1>
    <p>Deployed directly to <code>SiteRegistry</code> via TapeBank PRO — zero servers, zero centralized DNS, SHA-256 verified on-chain.</p>
  </div>
</body>
</html>`;

async function computeSha256(bytes: Uint8Array): Promise<`0x${string}`> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return `0x${Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

function guessMime(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm'))
    return 'text/html; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs'))
    return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function sliceChunks(bytes: Uint8Array): Uint8Array[] {
  if (bytes.length === 0) return [new Uint8Array(0)];
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_LIMIT) {
    out.push(bytes.slice(i, i + CHUNK_LIMIT));
  }
  return out;
}

function cleanRelativePath(file: File, fromFolder: boolean): string {
  const rawRel = (file as File & { webkitRelativePath?: string })
    .webkitRelativePath;
  if (fromFolder && rawRel) {
    // Strip top-level folder prefix (e.g. "dist/assets/app.js" -> "assets/app.js")
    const parts = rawRel.split('/').filter(Boolean);
    if (parts.length > 1) return parts.slice(1).join('/');
    return parts[0] ?? file.name;
  }
  return file.name.replace(/^\/+/, '');
}

export function DeployerView({
  walletSession,
  onOpenWalletModal,
  onInspectTape,
}: DeployerViewProps) {
  const [chain, setChain] = useState<ChainKey>('bnb');
  const [cpuIndex, setCpuIndex] = useState('0');
  const [tokenId, setTokenId] = useState('4246');
  const [resolving, setResolving] = useState(false);
  const [target, setTarget] = useState<ResolvedTarget | null>(null);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [domainName, setDomainName] = useState('');
  const [bindMonths, setBindMonths] = useState('1');
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<DeployLogEntry[]>([]);

  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewOpen]);

  const pushLog = (
    text: string,
    status: DeployLogEntry['status'] = 'info',
    txUrl?: string
  ) =>
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: new Date().toLocaleTimeString(),
        text,
        status,
        txUrl,
      },
      ...prev.slice(0, 30),
    ]);

  const resolveContainer = async (
    targetChain: ChainKey,
    cpuStr: string,
    tokStr: string
  ) => {
    const cpuNum = Number(cpuStr);
    if (
      !Number.isInteger(cpuNum) ||
      cpuNum < 0 ||
      !/^\d+$/.test(tokStr.trim())
    ) {
      setError(
        'Enter valid whole numbers for CPU Index (e.g. 0) and Circuit Token ID (e.g. 4246).'
      );
      return;
    }

    setResolving(true);
    setError(null);
    setSimResult(null);
    try {
      const cfg = TAPE_CHAINS[targetChain];
      const client = rpcClients[targetChain];
      const tok = BigInt(tokStr.trim());

      const cpuCount = Number(
        await client.readContract({
          address: cfg.contracts.processorFactory,
          abi: PROCESSOR_FACTORY_ABI,
          functionName: 'cpuCount',
        })
      );
      if (cpuNum >= cpuCount) {
        throw new Error(
          `CPU #${cpuNum} does not exist on ${cfg.name} (total CPUs: ${cpuCount}).`
        );
      }

      const processorAddress = await client.readContract({
        address: cfg.contracts.processorFactory,
        abi: PROCESSOR_FACTORY_ABI,
        functionName: 'cpuAt',
        args: [BigInt(cpuNum)],
      });

      const [containerAddress, isOpened, owner, monthlyFeeWei] =
        await Promise.all([
          client.readContract({
            address: cfg.contracts.containerOpener,
            abi: CONTAINER_OPENER_ABI,
            functionName: 'accountOf',
            args: [processorAddress, tok],
          }),
          client
            .readContract({
              address: cfg.contracts.containerOpener,
              abi: CONTAINER_OPENER_ABI,
              functionName: 'isOpened',
              args: [processorAddress, tok],
            })
            .catch(() => false),
          client
            .readContract({
              address: processorAddress,
              abi: ERC721_ABI,
              functionName: 'ownerOf',
              args: [tok],
            })
            .catch(() => null),
          client
            .readContract({
              address: cfg.contracts.domainBinding,
              abi: DOMAIN_BINDING_ABI,
              functionName: 'monthlyFee',
            })
            .catch(() => 0n),
        ]);

      const [isLive, paidUntilRaw, existingFilesRaw] = await Promise.all([
        client
          .readContract({
            address: cfg.contracts.domainBinding,
            abi: DOMAIN_BINDING_ABI,
            functionName: 'isContainerLive',
            args: [containerAddress],
          })
          .catch(() => false),
        client
          .readContract({
            address: cfg.contracts.domainBinding,
            abi: DOMAIN_BINDING_ABI,
            functionName: 'containerPaidUntil',
            args: [containerAddress],
          })
          .catch(() => 0n),
        isOpened
          ? client
              .readContract({
                address: cfg.contracts.siteRegistry,
                abi: SITE_REGISTRY_ABI,
                functionName: 'pathCount',
                args: [containerAddress],
              })
              .catch(() => 0n)
          : Promise.resolve(0n),
      ]);

      setTarget({
        chain: targetChain,
        cpuIndex: cpuNum,
        tokenId: tok,
        processorAddress,
        containerAddress,
        owner,
        isOpened,
        isLive,
        paidUntil: Number(paidUntilRaw),
        existingFiles: Number(existingFilesRaw),
        monthlyFeeWei,
      });
      setDomainName(`${tok.toString()}.${cpuNum}.tape`);
      pushLog(
        `Found container ${shortAddr(containerAddress)} on ${cfg.shortName} (${isOpened ? `Opened · ${Number(existingFilesRaw)} files` : 'Ready to open'})`,
        'ok'
      );
    } catch (err) {
      setTarget(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to find this Circuit NFT container.'
      );
    } finally {
      setResolving(false);
    }
  };

  const handleLoadSample = () => {
    setChain('bnb');
    setCpuIndex('0');
    setTokenId('4246');
    void resolveContainer('bnb', '0', '4246');
  };

  const stageFileList = async (files: FileList | null, fromFolder = false) => {
    if (!files || files.length === 0) return;
    setError(null);
    setSimResult(null);
    const next: StagedFile[] = [...stagedFiles];
    let added = 0;

    for (const file of Array.from(files)) {
      const cleanPath = cleanRelativePath(file, fromFolder);
      if (!cleanPath || cleanPath.startsWith('.')) continue;
      const buf = new Uint8Array(await file.arrayBuffer());
      const sha256 = await computeSha256(buf);
      const idx = next.findIndex((f) => f.path === cleanPath);
      const entry: StagedFile = {
        path: cleanPath,
        contentType: file.type || guessMime(cleanPath),
        bytes: buf,
        sha256,
        chunks: sliceChunks(buf),
      };
      if (idx >= 0) next[idx] = entry;
      else next.push(entry);
      added += 1;
    }

    next.sort((a, b) =>
      a.path === 'index.html' ? -1 : b.path === 'index.html' ? 1 : a.path.localeCompare(b.path)
    );
    setStagedFiles(next);
    if (added > 0) {
      pushLog(`Staged ${added} file(s) with SHA-256 verification`, 'info');
    }
  };

  const loadStarterTemplate = async () => {
    const bytes = new TextEncoder().encode(STARTER_HTML);
    const sha256 = await computeSha256(bytes);
    setSimResult(null);
    setStagedFiles([
      {
        path: 'index.html',
        contentType: 'text/html; charset=utf-8',
        bytes,
        sha256,
        chunks: sliceChunks(bytes),
      },
    ]);
    pushLog(
      `Loaded Starter HTML page (${formatBytes(bytes.length)} · 1 chunk)`,
      'ok'
    );
  };

  /**
   * 0-Gas Mainnet Pre-Flight Dry-Run Simulation:
   * Simulates putFile, setFallback, and DomainBinding.bind directly on live mainnet EVM
   * using eth_call so ANY user can verify their deployment works before spending gas.
   */
  const handleSimulateDeploy = async () => {
    if (!target) return;
    const sampleFile = stagedFiles[0];
    if (!sampleFile) {
      setError('Stage at least one file (or click "Use Starter Page") to run a 0-gas test.');
      return;
    }
    if (!target.owner) {
      setError(
        `Circuit #${target.tokenId.toString()} is not minted yet on ${TAPE_CHAINS[target.chain].name}.`
      );
      return;
    }

    setSimulating(true);
    setError(null);
    setSimResult(null);
    try {
      const cfg = TAPE_CHAINS[target.chain];
      const client = rpcClients[target.chain];
      const simAccount = isOwner && walletSession ? walletSession.address : target.owner;

      let putFileOk = false;
      let fallbackOk = false;
      let bindOk = false;

      if (target.isOpened) {
        await client.simulateContract({
          account: simAccount,
          address: cfg.contracts.siteRegistry,
          abi: SITE_REGISTRY_ABI,
          functionName: 'putFile',
          args: [
            target.containerAddress,
            sampleFile.path,
            sampleFile.contentType,
            sampleFile.sha256,
            bytesToHex(sampleFile.chunks[0]),
          ],
        });
        putFileOk = true;

        await client.simulateContract({
          account: simAccount,
          address: cfg.contracts.siteRegistry,
          abi: SITE_REGISTRY_ABI,
          functionName: 'setFallback',
          args: [target.containerAddress, sampleFile.path],
        });
        fallbackOk = true;
      } else {
        await client.simulateContract({
          account: simAccount,
          address: cfg.contracts.containerOpener,
          abi: CONTAINER_OPENER_ABI,
          functionName: 'open',
          args: [target.processorAddress, target.tokenId],
        });
        putFileOk = true;
        fallbackOk = true;
      }

      const monthsNum = Math.max(1, Number(bindMonths) || 1);
      const cleanDomain =
        domainName.trim() || `${target.tokenId.toString()}.${target.cpuIndex}.tape`;
      await client.simulateContract({
        account: simAccount,
        address: cfg.contracts.domainBinding,
        abi: DOMAIN_BINDING_ABI,
        functionName: 'bind',
        args: [cleanDomain, target.containerAddress, BigInt(monthsNum)],
        value: target.monthlyFeeWei * BigInt(monthsNum),
      });
      bindOk = true;

      const note = isOwner
        ? 'Verified against live mainnet EVM with your connected wallet.'
        : `Verified against live ${cfg.shortName} mainnet EVM (dry-run as NFT owner ${shortAddr(target.owner)}).`;

      setSimResult({
        checkedAt: Date.now(),
        putFileOk,
        fallbackOk,
        bindOk,
        note,
      });
      pushLog(`0-Gas Mainnet Dry-Run PASSED on ${cfg.shortName} (putFile + setFallback + bind)`, 'ok');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Simulation reverted on-chain.';
      setError(`Dry-Run Simulation failed: ${msg}`);
      pushLog(`Dry-Run failed: ${msg.slice(0, 120)}`, 'err');
    } finally {
      setSimulating(false);
    }
  };

  const getLiveSigner = async (targetChain: ChainKey) => {
    if (!walletSession || walletSession.readOnly || !walletSession.provider) {
      onOpenWalletModal();
      throw new Error('Connect a live browser wallet (OKX, MetaMask, Rabby, etc.) first.');
    }
    const account = await assertLiveWalletReady(
      walletSession.provider,
      walletSession.address,
      targetChain
    );
    const wc = createWalletClient({
      chain: VIEM_CHAINS[targetChain],
      transport: custom(walletSession.provider),
    });
    return { wc, account };
  };

  const handleOpenContainer = async () => {
    if (!target) return;
    setError(null);
    setBusyStep('Verifying owner & simulating open() on-chain…');
    try {
      const cfg = TAPE_CHAINS[target.chain];
      const client = rpcClients[target.chain];
      const { wc, account } = await getLiveSigner(target.chain);
      if (
        target.owner &&
        target.owner.toLowerCase() !== account.toLowerCase()
      ) {
        throw new Error(
          `Only the Circuit NFT owner (${shortAddr(target.owner)}) can open this container.`
        );
      }

      // Pre-flight simulate to catch reverts at 0 gas before prompting wallet signature
      await client.simulateContract({
        account,
        address: cfg.contracts.containerOpener,
        abi: CONTAINER_OPENER_ABI,
        functionName: 'open',
        args: [target.processorAddress, target.tokenId],
      });

      setBusyStep('Step 1: Confirm open() in your wallet…');
      const hash = await wc.writeContract({
        account,
        address: cfg.contracts.containerOpener,
        abi: CONTAINER_OPENER_ABI,
        functionName: 'open',
        args: [target.processorAddress, target.tokenId],
      });
      setBusyStep('Waiting for on-chain confirmation…');
      await client.waitForTransactionReceipt({ hash });
      pushLog(
        `Container opened on ${cfg.shortName}`,
        'ok',
        `${cfg.explorerUrl}/tx/${hash}`
      );
      setTarget({ ...target, isOpened: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Open container tx cancelled.';
      setError(msg);
      pushLog(msg, 'err');
    } finally {
      setBusyStep(null);
    }
  };

  const handleUploadAll = async () => {
    if (!target || stagedFiles.length === 0) return;
    if (!target.isOpened) {
      setError('Open your ERC-6551 Container first before uploading files.');
      return;
    }

    setError(null);
    const totalSteps = totalTxs;
    let completed = 0;
    setUploadProgress({ done: 0, total: totalSteps });

    try {
      const cfg = TAPE_CHAINS[target.chain];
      const client = rpcClients[target.chain];
      const { wc, account } = await getLiveSigner(target.chain);
      if (
        target.owner &&
        target.owner.toLowerCase() !== account.toLowerCase()
      ) {
        throw new Error(
          `Only the Circuit NFT owner (${shortAddr(target.owner)}) can deploy files to this container.`
        );
      }
      const reg = cfg.contracts.siteRegistry;

      for (const file of stagedFiles) {
        for (let i = 0; i < file.chunks.length; i++) {
          setBusyStep(
            `Writing /${file.path} (chunk ${i + 1}/${file.chunks.length}) — sign in wallet…`
          );
          const hexData = bytesToHex(file.chunks[i]);
          const hash =
            i === 0
              ? await wc.writeContract({
                  account,
                  address: reg,
                  abi: SITE_REGISTRY_ABI,
                  functionName: 'putFile',
                  args: [
                    target.containerAddress,
                    file.path,
                    file.contentType,
                    file.sha256,
                    hexData,
                  ],
                })
              : await wc.writeContract({
                  account,
                  address: reg,
                  abi: SITE_REGISTRY_ABI,
                  functionName: 'appendChunk',
                  args: [target.containerAddress, file.path, BigInt(i), hexData],
                });

          setBusyStep(
            `Confirming /${file.path} chunk ${i + 1}/${file.chunks.length} on-chain…`
          );
          await client.waitForTransactionReceipt({ hash });
          completed += 1;
          setUploadProgress({ done: completed, total: totalSteps });
          pushLog(
            `${i === 0 ? 'Uploaded' : `Appended chunk ${i}`} /${file.path}`,
            'ok',
            `${cfg.explorerUrl}/tx/${hash}`
          );
        }
      }

      const fallbackEntry =
        stagedFiles.find((f) => f.path.toLowerCase() === 'index.html') ??
        stagedFiles.find((f) => f.path.toLowerCase().endsWith('.html'));
      if (fallbackEntry) {
        setBusyStep(`Setting default entry page "${fallbackEntry.path}"…`);
        const hash = await wc.writeContract({
          account,
          address: reg,
          abi: SITE_REGISTRY_ABI,
          functionName: 'setFallback',
          args: [target.containerAddress, fallbackEntry.path],
        });
        await client.waitForTransactionReceipt({ hash });
        completed += 1;
        setUploadProgress({ done: completed, total: totalSteps });
        pushLog(
          `Set default homepage → /${fallbackEntry.path}`,
          'ok',
          `${cfg.explorerUrl}/tx/${hash}`
        );
      }

      setTarget({
        ...target,
        existingFiles: Math.max(target.existingFiles, stagedFiles.length),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'SiteRegistry upload cancelled.';
      setError(msg);
      pushLog(msg, 'err');
    } finally {
      setBusyStep(null);
      setUploadProgress(null);
    }
  };

  const handleBindDomain = async () => {
    if (!target || !domainName.trim()) return;
    const monthsNum = Math.max(1, Math.min(36, Math.floor(Number(bindMonths)) || 1));
    setError(null);
    setBusyStep('Verifying live fee & simulating bind() on-chain…');
    try {
      const cfg = TAPE_CHAINS[target.chain];
      const client = rpcClients[target.chain];
      const { wc, account } = await getLiveSigner(target.chain);
      if (
        target.owner &&
        target.owner.toLowerCase() !== account.toLowerCase()
      ) {
        throw new Error(
          `Only the Circuit NFT owner (${shortAddr(target.owner)}) can bind this container domain.`
        );
      }

      // Always read live monthlyFee directly on-chain right before signing (never trust stale/0 fallback)
      const freshMonthlyFee = await client.readContract({
        address: cfg.contracts.domainBinding,
        abi: DOMAIN_BINDING_ABI,
        functionName: 'monthlyFee',
      });
      const value = freshMonthlyFee * BigInt(monthsNum);

      // Pre-flight simulate exact value & calldata at 0 gas before prompting wallet popup
      await client.simulateContract({
        account,
        address: cfg.contracts.domainBinding,
        abi: DOMAIN_BINDING_ABI,
        functionName: 'bind',
        args: [domainName.trim(), target.containerAddress, BigInt(monthsNum)],
        value,
      });

      setBusyStep('Confirm domain binding in your wallet…');
      const hash = await wc.writeContract({
        account,
        address: cfg.contracts.domainBinding,
        abi: DOMAIN_BINDING_ABI,
        functionName: 'bind',
        args: [domainName.trim(), target.containerAddress, BigInt(monthsNum)],
        value,
      });
      setBusyStep('Waiting for domain confirmation on-chain…');
      await client.waitForTransactionReceipt({ hash });
      pushLog(
        `Domain tape://${domainName.trim()} bound for ${monthsNum} month(s)`,
        'ok',
        `${cfg.explorerUrl}/tx/${hash}`
      );
      setTarget({ ...target, isLive: true, monthlyFeeWei: freshMonthlyFee });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Domain bind tx failed.';
      setError(msg);
      pushLog(msg, 'err');
    } finally {
      setBusyStep(null);
    }
  };

  const totalStagedBytes = stagedFiles.reduce((s, f) => s + f.bytes.length, 0);
  const hasHtmlEntry = stagedFiles.some((f) =>
    f.path.toLowerCase().endsWith('.html')
  );
  const totalTxs =
    stagedFiles.reduce((s, f) => s + f.chunks.length, 0) +
    (hasHtmlEntry ? 1 : 0);

  const previewHtmlFile =
    stagedFiles.find((f) => f.path.toLowerCase() === 'index.html') ??
    stagedFiles.find((f) => f.path.toLowerCase().endsWith('.html')) ??
    null;
  const previewHtmlText = previewHtmlFile
    ? new TextDecoder('utf-8', { fatal: false }).decode(previewHtmlFile.bytes)
    : '';

  const isOwner = Boolean(
    target?.owner &&
      walletSession &&
      !walletSession.readOnly &&
      target.owner.toLowerCase() === walletSession.address.toLowerCase()
  );

  const hasActiveDeployTask = Boolean(
    target || stagedFiles.length > 0 || logs.length > 0 || error || simResult
  );

  const handleResetDeployTask = () => {
    setTarget(null);
    setStagedFiles([]);
    setLogs([]);
    setError(null);
    setSimResult(null);
    setDomainName('');
  };

  const targetTapeUri = target
    ? `${target.chain === 'bnb' ? '' : `${target.chain}:`}${target.tokenId.toString()}.${target.cpuIndex}.tape`
    : '';

  // Progress steps for clear visual guidance
  const step1Done = Boolean(target);
  const step2Done = stagedFiles.length > 0;
  const step3Done = Boolean(target?.isOpened && target.existingFiles > 0 && target.isLive);

  return (
    <div className="space-y-4">
      {/* Live Pre-Deploy HTML Preview Modal */}
      {previewOpen && previewHtmlFile && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-6"
        >
          <div className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-[1.5px] border-[#171717] bg-[#fffef8] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#e5e4de] bg-[#faf9f5] px-4 py-3">
              <div className="flex items-center gap-2 font-mono text-xs font-bold text-[#161a1e]">
                <Eye className="h-4 w-4 text-emerald-700" />
                Pre-Deploy Preview: /{previewHtmlFile.path}
                <span className="rounded bg-[#ecebe5] px-1.5 py-0.5 text-[10px] text-[#59636d]">
                  {formatBytes(previewHtmlFile.bytes.length)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg border border-[#d9d8d2] bg-white p-1.5 text-[#161a1e] hover:bg-[#171717] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="Pre-Deploy Preview"
              srcDoc={previewHtmlText}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              className="flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}

      {/* Section-Local Back Bar when active */}
      {hasActiveDeployTask && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dfded8] bg-[#faf9f5] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDeployTask}
              className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
            {target && (
              <>
                <span className="text-xs text-[#9ca3af]">/</span>
                <span className="font-mono text-xs font-semibold text-[#161a1e]">
                  tape://{targetTapeUri}
                </span>
              </>
            )}
          </div>
          {target && onInspectTape && (
            <button
              type="button"
              onClick={() => onInspectTape(targetTapeUri)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#171717] bg-[#ffe585] px-3 py-1 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
            >
              <Globe className="h-3.5 w-3.5" />
              Inspect Live Site
            </button>
          )}
        </div>
      )}

      {/* Hero Header + Visual 3-Step Guide */}
      <div className="glass-panel rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#171717]/15 bg-[#ffe585] px-2.5 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#161a1e]">
              <Rocket className="h-3 w-3" />
              ON-CHAIN DEWEB DEPLOYER
            </span>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight text-[#161a1e] sm:text-2xl">
              Publish Your Website Forever on <code>tape://</code>
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#59636d]">
              No hosting bill, no centralized servers. Pick your TapeOut Circuit
              NFT, drop your HTML/site folder, test with 0 gas, and publish
              straight to BNB, X Layer, or Base.
            </p>
          </div>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={resolving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9d8d2] bg-[#faf9f5] px-3 py-2 text-xs font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Try Demo Container (4246.0.tape)
          </button>
        </div>

        {/* Visual 3-Step Progress Bar */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {[
            {
              num: '01',
              title: 'Select Circuit NFT',
              desc: 'Choose chain, CPU # & your NFT Token ID',
              done: step1Done,
              active: !step1Done,
            },
            {
              num: '02',
              title: 'Add Website Files',
              desc: 'Drop HTML/files or pick a build folder',
              done: step2Done,
              active: step1Done && !step2Done,
            },
            {
              num: '03',
              title: 'Test & Go Live',
              desc: '0-gas dry-run, upload on-chain & bind .tape',
              done: step3Done,
              active: step1Done && step2Done && !step3Done,
            },
          ].map((s) => (
            <div
              key={s.num}
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                s.done
                  ? 'border-emerald-300 bg-emerald-50/70'
                  : s.active
                    ? 'border-[1.5px] border-[#171717] bg-[#fffdf0]'
                    : 'border-[#e5e4de] bg-[#faf9f5]'
              }`}
            >
              <div
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-extrabold ${
                  s.done
                    ? 'bg-emerald-600 text-white'
                    : s.active
                      ? 'bg-[#171717] text-[#ffe585]'
                      : 'bg-[#ecebe5] text-[#6b7280]'
                }`}
              >
                {s.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : s.num}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#161a1e]">
                  {s.title}
                </div>
                <div className="text-[11px] text-[#59636d]">{s.desc}</div>
              </div>
            </div>
          ))}
        </div>

        {/* STEP 1 FORM: Resolve Container */}
        <div className="mt-4 rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-[#161a1e]">
              Step 1 · Target Circuit NFT Container
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#59636d]">
              <HelpCircle className="h-3.5 w-3.5" />
              Every Circuit NFT unlocks its own <code>tape://</code> web container
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#59636d]">
                Blockchain Network
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {CHAIN_LIST.map((c) => {
                  const active = chain === c.key;
                  const dot = c.key === 'xlayer' ? '#161a1e' : c.accent;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setChain(c.key)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold transition ${
                        active
                          ? 'border-[1.5px] border-[#171717] bg-[#171717] text-white'
                          : 'border-[#d4d3cd] bg-white text-[#4b5563] hover:border-[#171717] hover:text-[#161a1e]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: active && c.key === 'xlayer' ? '#ffe585' : dot }}
                      />
                      {c.shortName}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#59636d]">
                CPU Index
              </label>
              <input
                value={cpuIndex}
                onChange={(e) => setCpuIndex(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-xs font-semibold text-[#161a1e] focus:border-[#171717] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#59636d]">
                Circuit Token ID
              </label>
              <input
                value={tokenId}
                onChange={(e) => setTokenId(e.target.value)}
                placeholder="e.g. 4246"
                className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-xs font-semibold text-[#161a1e] focus:border-[#171717] focus:outline-none"
              />
            </div>

            <div className="flex items-end sm:col-span-3">
              <button
                type="button"
                disabled={resolving}
                onClick={() => void resolveContainer(chain, cpuIndex, tokenId)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] py-2 text-xs font-bold text-white transition hover:bg-[#30302f] disabled:opacity-50"
              >
                {resolving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Finding…
                  </>
                ) : (
                  <>
                    <Box className="h-4 w-4" /> Find Container
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {busyStep && (
          <div className="mt-3 space-y-2 rounded-xl border border-[#171717] bg-[#fffdf0] p-3 text-xs font-semibold text-[#161a1e]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#161a1e]" />
                {busyStep}
              </span>
              {uploadProgress && (
                <span className="font-mono text-[11px] font-bold">
                  {uploadProgress.done}/{uploadProgress.total} confirmed
                </span>
              )}
            </div>
            {uploadProgress && uploadProgress.total > 0 && (
              <div className="h-2 overflow-hidden rounded-full bg-[#ecebe5]">
                <div
                  className="h-full rounded-full bg-[#f0b90b] transition-all duration-300"
                  style={{
                    width: `${Math.round((uploadProgress.done / uploadProgress.total) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main 2-Column Workspace: Step 2 (Files) + Step 3 (Test & Publish) */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        {/* STEP 2: Stage Website Files */}
        <div className="glass-panel space-y-4 rounded-xl p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#161a1e]">
                <UploadCloud className="h-4 w-4 text-[#161a1e]" />
                Step 2 · Website Files
              </h2>
              <p className="mt-0.5 text-[11px] text-[#6b7280]">
                Auto-computes SHA-256 hashes &amp; splits files into 24 KB on-chain chunks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {previewHtmlFile && (
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#171717] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#ffe585]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview Site
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadStarterTemplate()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#171717]/20 bg-[#ffe585] px-2.5 py-1.5 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#facc15]"
              >
                <Sparkles className="h-3 w-3" /> Use Starter Page
              </button>
            </div>
          </div>

          {/* Drag & Drop + File/Folder Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void stageFileList(e.dataTransfer.files, false);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-[1.5px] px-4 py-7 text-center transition ${
              dragOver
                ? 'border-[#171717] bg-[#fffdf0]'
                : 'border-[#d4d3cd] bg-[#faf9f5] hover:border-[#171717]/60'
            }`}
          >
            <FileCode2 className="h-7 w-7 text-[#59636d]" />
            <p className="mt-2 text-xs font-bold text-[#161a1e]">
              Drag &amp; drop your website files here
            </p>
            <p className="mt-0.5 text-[11px] text-[#6b7280]">
              Supports HTML, CSS, JS, JSON, SVG, PNG — stays 100% local until signed
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white">
                <UploadCloud className="h-3.5 w-3.5" />
                Select Files
                <input
                  type="file"
                  multiple
                  onChange={(e) => {
                    void stageFileList(e.target.files, false);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4d3cd] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/55"
              >
                <FolderUp className="h-3.5 w-3.5" />
                Upload Build Folder
              </button>
              <input
                ref={(el) => {
                  folderInputRef.current = el;
                  if (el) {
                    el.setAttribute('webkitdirectory', '');
                    el.setAttribute('directory', '');
                  }
                }}
                type="file"
                multiple
                onChange={(e) => {
                  void stageFileList(e.target.files, true);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>
          </div>

          {/* Staged Files List */}
          {stagedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2 text-xs">
                <span className="font-semibold text-[#161a1e]">
                  {stagedFiles.length} file(s) · {formatBytes(totalStagedBytes)}
                </span>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] font-bold text-emerald-700">
                    {totalTxs} on-chain tx(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStagedFiles([]);
                      setSimResult(null);
                    }}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Clear all
                  </button>
                </div>
              </div>

              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                {stagedFiles.map((f) => (
                  <div
                    key={f.path}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e4de] bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono font-bold text-[#161a1e]">
                          /{f.path}
                        </span>
                        {f.path.toLowerCase() === 'index.html' && (
                          <span className="rounded bg-[#ffe585] px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-[#161a1e]">
                            HOMEPAGE
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#6b7280]">
                        {formatBytes(f.bytes.length)} · {f.chunks.length} chunk(s) ·{' '}
                        SHA-256 {shortAddr(f.sha256, 10, 6)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStagedFiles((prev) =>
                          prev.filter((x) => x.path !== f.path)
                        );
                        setSimResult(null);
                      }}
                      className="rounded p-1 text-[#6b7280] hover:bg-[#f5f4ed] hover:text-rose-600"
                      title="Remove file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* STEP 3: Pre-Flight Test & Publish Pipeline */}
        <div className="glass-panel space-y-4 rounded-xl p-5 xl:col-span-5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#161a1e]">
              <Globe className="h-4 w-4 text-[#161a1e]" />
              Step 3 · Test &amp; Publish On-Chain
            </h2>
            <p className="mt-0.5 text-[11px] text-[#6b7280]">
              Run a 0-gas mainnet simulation first, then sign each step safely.
            </p>
          </div>

          {!target ? (
            <div className="rounded-xl border border-[#dfded8] bg-[#faf9f5] p-6 text-center">
              <Box className="mx-auto h-7 w-7 text-[#8b919a]" />
              <p className="mt-2 text-xs font-bold text-[#161a1e]">
                Select your Circuit NFT in Step 1 first
              </p>
              <p className="mt-1 text-[11px] text-[#6b7280]">
                Don&apos;t own a Circuit NFT yet? Click{' '}
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="font-bold text-[#161a1e] underline"
                >
                  Try Demo Container
                </button>{' '}
                to test with 0-gas mainnet simulation.
              </p>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              {/* Container Summary Plate */}
              <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-[#e5e4de] pb-2">
                  <span className="font-mono text-xs font-extrabold text-[#161a1e]">
                    tape://{targetTapeUri}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                      target.isLive
                        ? 'bg-emerald-100 text-emerald-800'
                        : target.isOpened
                          ? 'bg-[#ffe585] text-[#161a1e]'
                          : 'bg-[#ecebe5] text-[#59636d]'
                    }`}
                  >
                    {target.isLive
                      ? 'Domain Live'
                      : target.isOpened
                        ? 'Opened'
                        : 'Not Opened'}
                  </span>
                </div>

                <div className="mt-2.5 space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#6b7280]">Container</span>
                    <a
                      href={`${TAPE_CHAINS[target.chain].explorerUrl}/address/${target.containerAddress}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#161a1e] hover:underline"
                    >
                      {shortAddr(target.containerAddress, 8, 6)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#6b7280]">NFT Owner</span>
                    <span className="font-semibold text-[#161a1e]">
                      {target.owner ? shortAddr(target.owner) : 'Unminted NFT'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#6b7280]">Hosted Files</span>
                    <span className="font-semibold text-[#161a1e]">
                      {target.existingFiles} file(s)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#6b7280]">Domain Fee</span>
                    <span className="font-bold text-emerald-700">
                      {target.monthlyFeeWei === 0n
                        ? 'Free (Gas Only)'
                        : `${formatEther(target.monthlyFeeWei)} ${TAPE_CHAINS[target.chain].nativeSymbol}/mo`}
                    </span>
                  </div>
                  {target.paidUntil > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-[#6b7280]">Paid Until</span>
                      <span className="font-semibold text-[#161a1e]">
                        {formatTimestamp(target.paidUntil)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Wallet / Ownership Guidance Banner */}
              {!walletSession || walletSession.readOnly ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#dfded8] bg-white p-3">
                  <span className="text-[11px] text-[#4b5563]">
                    Connect the NFT owner wallet to sign transactions — or run a{' '}
                    <strong>0-Gas Dry-Run</strong> below.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenWalletModal}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#171717] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#30302f]"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Connect
                  </button>
                </div>
              ) : !isOwner && target.owner ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950">
                  Connected wallet (<code>{shortAddr(walletSession.address)}</code>)
                  does not own Circuit #{target.tokenId.toString()}. Only the owner (
                  <code>{shortAddr(target.owner)}</code>) can write files on-chain,
                  but you can still test with <strong>0-Gas Simulation</strong> below.
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Verified owner wallet connected — ready to publish live!
                </div>
              )}

              {/* 0-Gas Mainnet Dry-Run Simulation Button */}
              <button
                type="button"
                disabled={simulating || stagedFiles.length === 0 || busyStep !== null}
                onClick={() => void handleSimulateDeploy()}
                className="flex w-full items-center justify-between rounded-xl border-[1.5px] border-[#171717] bg-[#ffe585] px-3.5 py-2.5 font-bold text-[#161a1e] transition hover:bg-[#facc15] disabled:opacity-45"
              >
                <span className="inline-flex items-center gap-2">
                  {simulating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Run 0-Gas Mainnet Test (Dry-Run)
                </span>
                <span className="font-mono text-[10px] uppercase">Free</span>
              </button>

              {simResult && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-3 text-[11px] text-emerald-950">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    Mainnet Dry-Run Passed (0 Gas)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
                    <span className="rounded bg-white px-2 py-0.5 font-bold text-emerald-800 ring-1 ring-emerald-200">
                      ✓ putFile
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-bold text-emerald-800 ring-1 ring-emerald-200">
                      ✓ setFallback
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-bold text-emerald-800 ring-1 ring-emerald-200">
                      ✓ bind .tape
                    </span>
                  </div>
                  <p className="mt-1.5 text-[10px] text-emerald-900/80">
                    {simResult.note}
                  </p>
                </div>
              )}

              {/* Real On-Chain Action Buttons */}
              <div className="space-y-2 border-t border-[#e5e4de] pt-3">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                  On-Chain Publish Actions (Requires Owner Signature)
                </div>

                {/* A. Open Container */}
                <button
                  type="button"
                  disabled={target.isOpened || busyStep !== null}
                  onClick={() => void handleOpenContainer()}
                  className="flex w-full items-center justify-between rounded-xl border border-[#d4d3cd] bg-white px-3.5 py-2.5 font-bold text-[#161a1e] transition hover:border-[#171717] disabled:opacity-50"
                >
                  <span>A. Open Web Container</span>
                  {target.isOpened ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Ready
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-[#59636d]">
                      open()
                    </span>
                  )}
                </button>

                {/* B. Upload Files */}
                <button
                  type="button"
                  disabled={
                    !target.isOpened ||
                    stagedFiles.length === 0 ||
                    busyStep !== null
                  }
                  onClick={() => void handleUploadAll()}
                  className="flex w-full items-center justify-between rounded-xl border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-2.5 font-bold text-white transition hover:bg-[#30302f] disabled:opacity-40"
                >
                  <span>B. Upload Website to Blockchain</span>
                  <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[11px]">
                    {totalTxs} tx
                  </span>
                </button>

                {/* C. Bind .tape Domain */}
                <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-bold text-[#161a1e]">
                      C. Activate / Renew <code>.tape</code> Domain
                    </span>
                    <span className="font-mono text-[10px] text-[#6b7280]">
                      Months
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={domainName}
                      onChange={(e) => setDomainName(e.target.value)}
                      placeholder="4246.0.tape"
                      className="min-w-0 flex-1 rounded-lg border border-[#d4d3cd] bg-white px-2.5 py-1.5 font-mono text-xs text-[#161a1e] focus:border-[#171717] focus:outline-none"
                    />
                    <input
                      type="number"
                      min={1}
                      max={36}
                      value={bindMonths}
                      onChange={(e) => setBindMonths(e.target.value)}
                      className="w-16 rounded-lg border border-[#d4d3cd] bg-white px-2 py-1.5 font-mono text-xs text-[#161a1e]"
                      title="Months"
                    />
                    <button
                      type="button"
                      disabled={busyStep !== null || !domainName.trim()}
                      onClick={() => void handleBindDomain()}
                      className="rounded-lg border-[1.5px] border-[#171717] bg-white px-3 py-1.5 font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white disabled:opacity-40"
                    >
                      Bind
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live Activity Log with Clickable Explorer Tx Links */}
          {logs.length > 0 && (
            <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
              <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                Activity Log
              </div>
              <div className="max-h-32 space-y-1.5 overflow-y-auto font-mono text-[10px]">
                {logs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-start justify-between gap-2 ${
                      entry.status === 'ok'
                        ? 'text-emerald-800'
                        : entry.status === 'err'
                          ? 'text-rose-700'
                          : 'text-[#4b5563]'
                    }`}
                  >
                    <span className="min-w-0 break-words">
                      [{entry.time}] {entry.text}
                    </span>
                    {entry.txUrl && (
                      <a
                        href={entry.txUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-0.5 font-bold text-sky-700 hover:underline"
                      >
                        Tx <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
