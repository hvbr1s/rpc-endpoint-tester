#!/usr/bin/env ts-node

import * as https from 'https';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';
import { URL } from 'url';

dotenv.config()

const TEST_ADDRESS =  process.env.FORDEFI_EVM_VAULT_ADDRESS || ""

interface JsonRpcRequest {
  jsonrpc: '2.0';
  method: string;
  params: any[];
  id: number;
}

interface JsonRpcResponse<T = any> {
  jsonrpc: '2.0';
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
  id: number;
}

interface RpcResponse<T = any> {
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
  responseTime: number;
  httpVersion: string;
  statusCode?: number;
  headers?: http.IncomingHttpHeaders;
}

interface BlockNumberResult {
  blockNumber: number;
  responseTime: number;
  httpVersion: string;
}

interface FeeHistoryResult {
  baseFeePerGas?: (string | number)[];
  gasUsedRatio: number[];
  oldestBlock: string;
  reward?: (string | number)[][];
}

interface TestResult {
  passed: number;
  failed: number;
  tests: Record<string, boolean>;
}

interface ChainInfo {
  [key: number]: string;
}

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m'
} as const;

class RPCTester {
  private rpcUrl: string;
  private expectedChainId: number | null;
  private parsedUrl: URL;
  private isHttps: boolean;
  private requestId: number = 0;
  private responseLog: { method: string; params: any[]; response: any }[] = [];
  private markdownLines: string[] = [];
  private results: {
    chainId?: number;
    chainName?: string;
    blockNumber?: number;
    eip1559?: boolean;
  } = {};

  constructor(rpcUrl: string, expectedChainId: number | null = null) {
    this.rpcUrl = rpcUrl;
    this.expectedChainId = expectedChainId;
    this.parsedUrl = new URL(rpcUrl);
    this.isHttps = this.parsedUrl.protocol === 'https:';
  }

  private md(line: string = ''): void {
    this.markdownLines.push(line);
  }

  private async makeRequest<T = any>(method: string, params: any[] = []): Promise<RpcResponse<T>> {
    return new Promise((resolve, reject) => {
      const requestData: JsonRpcRequest = {
        jsonrpc: '2.0',
        method: method,
        params: params,
        id: ++this.requestId
      };

      const data = JSON.stringify(requestData);

      const options: http.RequestOptions = {
        hostname: this.parsedUrl.hostname,
        port: this.parsedUrl.port || (this.isHttps ? 443 : 80),
        path: this.parsedUrl.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data)
        }
      };

      const startTime = Date.now();
      const client = this.isHttps ? https : http;
      
      const req = client.request(options, (res: http.IncomingMessage) => {
        let responseData = '';
        const responseTime = Date.now() - startTime;
        
        res.on('data', (chunk: Buffer) => {
          responseData += chunk.toString();
        });

        res.on('end', () => {
          try {
            const parsed: JsonRpcResponse<T> = JSON.parse(responseData);
            this.responseLog.push({
              method,
              params,
              response: parsed
            });
            resolve({
              result: parsed.result,
              error: parsed.error,
              responseTime: responseTime,
              httpVersion: res.httpVersion,
              statusCode: res.statusCode,
              headers: res.headers
            });
          } catch (e) {
            reject(new Error(`Failed to parse response: ${(e as Error).message}`));
          }
        });
      });

      req.on('error', (e: Error) => {
        reject(new Error(`Request failed: ${e.message}`));
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.setTimeout(10000);
      req.write(data);
      req.end();
    });
  }

  public async testChainId(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_chainId...${colors.reset}`);
    
    try {
      const response = await this.makeRequest<string>('eth_chainId');
      
      if (response.error) {
        throw new Error(response.error.message);
      }
      
      if (!response.result) {
        throw new Error('No result returned');
      }

      const chainId = parseInt(response.result, 16);
      this.results.chainId = chainId;

      const chainNames: ChainInfo = {
        1: 'Ethereum Mainnet',
        5: 'Goerli Testnet',
        11155111: 'Sepolia Testnet',
        137: 'Polygon Mainnet',
        80001: 'Polygon Mumbai',
        56: 'BSC Mainnet',
        97: 'BSC Testnet',
        43114: 'Avalanche C-Chain',
        43113: 'Avalanche Fuji',
        42161: 'Arbitrum One',
        421613: 'Arbitrum Goerli',
        10: 'Optimism',
        420: 'Optimism Goerli',
        8453: 'Base Mainnet',
        84531: 'Base Goerli',
        1329: 'SEI Mainnet',
        16661: '0G-Aristotle',
        9600: 'RouterChain',
        23294: 'Oasis Sapphire',
        239: 'TAC Mainnet',
        42793: 'Etherlink',
        988: 'Stable Mainnet',
        5464: "Saga EVM",
        42429: "Tempo",
        4114: "Citrea Mainnet",
        4326: "MegaETH",
        40: "Telos EVM",
        500: "Mantle",
        4217: "Tempo",
        295: "Hedera EVM"
      };
      
      const chainName = chainNames[chainId] || 'Unknown chain';
      this.results.chainName = chainName;

      console.log(`${colors.green}✓${colors.reset} Chain ID: ${chainId} ${chainNames[chainId] ? `(${chainNames[chainId]})` : '(Unknown chain)'}`);
      console.log(`  Response time: ${response.responseTime}ms`);

      this.md(`### eth_chainId`);
      this.md(`- **Result:** ✅ Chain ID: ${chainId} (${chainName})`);
      this.md(`- **Response time:** ${response.responseTime}ms`);

      if (this.expectedChainId && chainId !== this.expectedChainId) {
        console.log(`${colors.yellow}⚠ Warning: Expected chain ID ${this.expectedChainId}, got ${chainId}${colors.reset}`);
        this.md(`- ⚠️ **Warning:** Expected chain ID ${this.expectedChainId}, got ${chainId}`);
      }
      this.md();

      return true;
    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`### eth_chainId`);
      this.md(`- **Result:** ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  public async testBlockNumber(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_blockNumber (multiple calls)...${colors.reset}`);
    
    const numCalls = 5;
    const results: BlockNumberResult[] = [];
    let http2Detected = false;
    
    try {
      for (let i = 0; i < numCalls; i++) {
        const response = await this.makeRequest<string>('eth_blockNumber');
        
        if (response.error) {
          throw new Error(response.error.message);
        }
        
        if (!response.result) {
          throw new Error('No result returned');
        }

        const blockNumber = parseInt(response.result, 16);
        results.push({
          blockNumber,
          responseTime: response.responseTime,
          httpVersion: response.httpVersion
        });
        
        if (response.httpVersion === '2.0') {
          http2Detected = true;
        }
      }
      if (results.length === 0) {
        throw new Error('No successful block number responses');
      }
      
      this.results.blockNumber = results[results.length - 1]!.blockNumber;
      
      // stats
      const responseTimes = results.map(r => r.responseTime);
      const avgResponseTime = responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length;
      const minResponseTime = Math.min(...responseTimes);
      const maxResponseTime = Math.max(...responseTimes);
      
      const httpVer = http2Detected ? 'HTTP/2' : results[0]!.httpVersion;

      console.log(`${colors.green}✓${colors.reset} Latest block: ${results[results.length - 1]!.blockNumber}`);
      console.log(`  HTTP Version: ${httpVer}`);
      console.log(`  Response times (${numCalls} calls):`);
      console.log(`    Average: ${avgResponseTime.toFixed(2)}ms`);
      console.log(`    Min: ${minResponseTime}ms`);
      console.log(`    Max: ${maxResponseTime}ms`);

      this.md(`### eth_blockNumber`);
      this.md(`- **Result:** ✅ Latest block: ${results[results.length - 1]!.blockNumber}`);
      this.md(`- **HTTP Version:** ${httpVer}`);
      this.md(`- **Response times** (${numCalls} calls): avg ${avgResponseTime.toFixed(2)}ms / min ${minResponseTime}ms / max ${maxResponseTime}ms`);

      // Check if blocks are incrementing (network is active)
      const blockNumbers = results.map(r => r.blockNumber);
      const isIncrementing = blockNumbers.some((block, i) =>
        i > 0 && block > blockNumbers[i - 1]!
      );

      if (isIncrementing) {
        console.log(`  ${colors.cyan}Network appears active (blocks incrementing)${colors.reset}`);
        this.md(`- Network appears active (blocks incrementing)`);
      }
      this.md();

      return true;
    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`### eth_blockNumber`);
      this.md(`- **Result:** ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  public async testGetBalance(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_getBalance...${colors.reset}`);
    
    const testAddresses: string[] = [
      '0x0000000000000000000000000000000000000000', 
      TEST_ADDRESS, 
    ];
    
    this.md(`### eth_getBalance`);
    try {
      for (const address of testAddresses) {
        const response = await this.makeRequest<string>('eth_getBalance', [address, 'latest']);

        if (response.error) {
          throw new Error(response.error.message);
        }

        if (!response.result) {
          throw new Error('No result returned');
        }

        const balanceWei = BigInt(response.result);
        const balanceEth = Number(balanceWei) / 1e18;

        console.log(`${colors.green}✓${colors.reset} Address: ${address.slice(0, 10)}...`);
        console.log(`  Balance: ${balanceEth.toFixed(6)} ETH/SEI/BNB/0G (${balanceWei} wei)`);
        console.log(`  Response time: ${response.responseTime}ms`);

        this.md(`- ✅ \`${address.slice(0, 10)}...\` — Balance: ${balanceEth.toFixed(6)} native token (${response.responseTime}ms)`);
      }
      this.md();

      return true;
    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`- ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  public async testFeeHistory(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_feeHistory (EIP-1559 support)...${colors.reset}`);

    try {
      let response = await this.makeRequest<FeeHistoryResult>('eth_feeHistory', [
        '0xa', // 10 blocks in hex
        'latest',
        [25, 50, 75] // percentiles
      ]);

      let parameterFormat: 'hex' | 'number' | null = null;
      if (response.error) {
        const hexError = response.error.message;

        // Try number format if hex failed (common error patterns)
        if (hexError.includes('unmarshal') || hexError.includes('destruct') ||
            hexError.includes('parse') || hexError.includes('invalid') ||
            hexError.includes('type') || hexError.includes('expected')) {

          console.log(`  ${colors.yellow}Hex format failed, trying number format...${colors.reset}`);

          response = await this.makeRequest<FeeHistoryResult>('eth_feeHistory', [
            10, // 10 blocks as number
            'latest',
            [25, 50, 75] // percentiles
          ]);

          if (!response.error) {
            parameterFormat = 'number';
          }
        }

        // If still erroring, check if it's lack of EIP-1559 support
        if (response.error) {
          if (response.error.message.includes('not found') ||
              response.error.message.includes('not supported')) {
            console.log(`${colors.yellow}⚠ EIP-1559 not supported (Legacy gas pricing)${colors.reset}`);
            this.results.eip1559 = false;
            return true;
          }
          throw new Error(response.error.message);
        }
      } else {
        parameterFormat = 'hex';
      }
      
      if (!response.result) {
        throw new Error('No result returned');
      }

      const feeHistory = response.result;
      this.results.eip1559 = true;
      
      this.md(`### eth_feeHistory`);

      // Check if baseFeePerGas exists (EIP-1559 indicator)
      if (feeHistory.baseFeePerGas && feeHistory.baseFeePerGas.length > 0) {
        const latestBaseFeeRaw = feeHistory.baseFeePerGas[feeHistory.baseFeePerGas.length - 1]!;
        const latestBaseFee = BigInt(typeof latestBaseFeeRaw === 'number' ? `0x${latestBaseFeeRaw.toString(16)}` : latestBaseFeeRaw);
        const latestBaseFeeGwei = Number(latestBaseFee) / 1e9;

        console.log(`${colors.green}✓ EIP-1559 Supported${colors.reset}`);
        if (parameterFormat) {
          console.log(`  ${colors.cyan}Parameter format: ${parameterFormat === 'hex' ? 'Hex string (0xa)' : 'Number (10)'}${colors.reset}`);
        }

        // Check if reward field is present
        const hasRewardField = feeHistory.reward && feeHistory.reward.length > 0;
        if (hasRewardField) {
          console.log(`  ${colors.cyan}Reward field: ✓ Supported (returns priority fee percentiles)${colors.reset}`);
        } else {
          console.log(`  ${colors.yellow}Reward field: ✗ Not supported (no priority fee data)${colors.reset}`);
        }

        console.log(`  Latest base fee: ${latestBaseFeeGwei.toFixed(2)} Gwei`);

        // Calculate average base fee
        const avgBaseFee = feeHistory.baseFeePerGas.reduce((sum: number, fee) => {
          const feeValue = typeof fee === 'number' ? `0x${fee.toString(16)}` : fee;
          return sum + Number(BigInt(feeValue)) / 1e9;
        }, 0) / feeHistory.baseFeePerGas.length;

        console.log(`  Average base fee (last 10 blocks): ${avgBaseFee.toFixed(2)} Gwei`);

        this.md(`- **Result:** ✅ EIP-1559 Supported`);
        if (parameterFormat) {
          this.md(`- **Parameter format:** ${parameterFormat === 'hex' ? 'Hex string (0xa)' : 'Number (10)'}`);
        }
        this.md(`- **Reward field:** ${hasRewardField ? '✅ Supported' : '❌ Not supported'}`);
        this.md(`- **Latest base fee:** ${latestBaseFeeGwei.toFixed(2)} Gwei`);
        this.md(`- **Avg base fee (last 10 blocks):** ${avgBaseFee.toFixed(2)} Gwei`);

        // Show reward percentiles if available
        if (feeHistory.reward && feeHistory.reward.length > 0) {
          const latestRewards = feeHistory.reward[feeHistory.reward.length - 1];
          if (latestRewards && latestRewards.length > 0) {
            console.log(`  Priority fee percentiles (latest block):`);
            const reward25 = typeof latestRewards[0] === 'number' ? `0x${latestRewards[0].toString(16)}` : latestRewards[0]!;
            const reward50 = typeof latestRewards[1] === 'number' ? `0x${latestRewards[1].toString(16)}` : latestRewards[1]!;
            const reward75 = typeof latestRewards[2] === 'number' ? `0x${latestRewards[2].toString(16)}` : latestRewards[2]!;
            console.log(`    25th: ${(Number(BigInt(reward25)) / 1e9).toFixed(2)} Gwei`);
            console.log(`    50th: ${(Number(BigInt(reward50)) / 1e9).toFixed(2)} Gwei`);
            console.log(`    75th: ${(Number(BigInt(reward75)) / 1e9).toFixed(2)} Gwei`);
            this.md(`- **Priority fee percentiles:** 25th: ${(Number(BigInt(reward25)) / 1e9).toFixed(2)} / 50th: ${(Number(BigInt(reward50)) / 1e9).toFixed(2)} / 75th: ${(Number(BigInt(reward75)) / 1e9).toFixed(2)} Gwei`);
          }
        }
      } else {
        console.log(`${colors.yellow}⚠ Legacy gas pricing (No EIP-1559)${colors.reset}`);
        this.results.eip1559 = false;
        this.md(`- **Result:** ⚠️ Legacy gas pricing (No EIP-1559)`);
      }

      console.log(`  Response time: ${response.responseTime}ms`);
      this.md(`- **Response time:** ${response.responseTime}ms`);
      this.md();
      return true;

    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`### eth_feeHistory`);
      this.md(`- **Result:** ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  public async testGetTransactionByHash(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_getTransactionByHash...${colors.reset}`);

    try {
      // First, get the latest block to find a transaction hash
      const blockResponse = await this.makeRequest<{
        transactions: string[] | { hash: string }[];
      }>('eth_getBlockByNumber', ['latest', false]);

      if (blockResponse.error) {
        throw new Error(`Failed to get block: ${blockResponse.error.message}`);
      }

      if (!blockResponse.result) {
        throw new Error('No block result returned');
      }

      const transactions = blockResponse.result.transactions;

      if (!transactions || transactions.length === 0) {
        // Try a few blocks back if latest has no transactions
        console.log(`  ${colors.yellow}Latest block has no transactions, checking previous blocks...${colors.reset}`);

        for (let i = 1; i <= 10; i++) {
          const prevBlockResponse = await this.makeRequest<{
            transactions: string[] | { hash: string }[];
          }>('eth_getBlockByNumber', [`0x${(this.results.blockNumber! - i).toString(16)}`, false]);

          if (prevBlockResponse.result?.transactions?.length) {
            const firstTx = prevBlockResponse.result.transactions[0]!;
            const txHash = typeof firstTx === 'string' ? firstTx : firstTx.hash;

            return await this.fetchAndDisplayTransaction(txHash);
          }
        }

        console.log(`${colors.yellow}⚠ No transactions found in recent blocks to test with${colors.reset}`);
        this.md(`### eth_getTransactionByHash`);
        this.md(`- **Result:** ⚠️ No transactions found in recent blocks to test with`);
        this.md();
        return true; // Not a failure of the RPC, just no transactions
      }

      // Get the first transaction hash
      const firstTx = transactions[0]!;
      const txHash = typeof firstTx === 'string' ? firstTx : firstTx.hash;
      return await this.fetchAndDisplayTransaction(txHash);

    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`### eth_getTransactionByHash`);
      this.md(`- **Result:** ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  private async fetchAndDisplayTransaction(txHash: string): Promise<boolean> {
    const response = await this.makeRequest<{
      hash: string;
      blockNumber: string;
      from: string;
      to: string | null;
      value: string;
      gasPrice?: string;
      maxFeePerGas?: string;
      maxPriorityFeePerGas?: string;
      type?: string;
    }>('eth_getTransactionByHash', [txHash]);

    if (response.error) {
      throw new Error(response.error.message);
    }

    if (!response.result) {
      throw new Error('No transaction result returned');
    }

    const tx = response.result;
    const valueWei = BigInt(tx.value);
    const valueEth = Number(valueWei) / 1e18;
    const blockNum = parseInt(tx.blockNumber, 16);
    const txType = tx.type ? parseInt(tx.type, 16) : 0;

    const txTypeLabel = txType === 2 ? 'EIP-1559' : txType === 1 ? 'EIP-2930' : 'Legacy';

    console.log(`${colors.green}✓${colors.reset} Transaction found`);
    console.log(`  Hash: ${tx.hash.slice(0, 20)}...`);
    console.log(`  Block: ${blockNum}`);
    console.log(`  From: ${tx.from.slice(0, 14)}...`);
    console.log(`  To: ${tx.to ? tx.to.slice(0, 14) + '...' : 'Contract Creation'}`);
    console.log(`  Value: ${valueEth.toFixed(6)} native token`);
    console.log(`  Type: ${txTypeLabel}`);

    // Check for gasPrice field
    const hasGasPrice = !!tx.gasPrice;
    if (hasGasPrice) {
      const gasPriceGwei = Number(BigInt(tx.gasPrice!)) / 1e9;
      console.log(`  ${colors.green}gasPrice field: ✓ Present${colors.reset}`);
      console.log(`    Raw: ${tx.gasPrice}`);
      console.log(`    Value: ${gasPriceGwei.toFixed(4)} Gwei`);
    } else {
      console.log(`  ${colors.red}gasPrice field: ✗ Missing${colors.reset}`);
    }

    console.log(`  Response time: ${response.responseTime}ms`);

    this.md(`### eth_getTransactionByHash`);
    this.md(`- **Result:** ✅ Transaction found`);
    this.md(`- **Hash:** \`${tx.hash}\``);
    this.md(`- **Block:** ${blockNum}`);
    this.md(`- **From:** \`${tx.from}\``);
    this.md(`- **To:** \`${tx.to || 'Contract Creation'}\``);
    this.md(`- **Value:** ${valueEth.toFixed(6)} native token`);
    this.md(`- **Type:** ${txTypeLabel}`);
    this.md(`- **gasPrice field:** ${hasGasPrice ? '✅ Present' : '❌ Missing'}`);
    this.md(`- **Response time:** ${response.responseTime}ms`);
    this.md();

    return hasGasPrice;
  }

  // Additional test for gas price (legacy)
  public async testGasPrice(): Promise<boolean> {
    console.log(`\n${colors.bright}Testing eth_gasPrice (Legacy gas)...${colors.reset}`);
    
    try {
      const response = await this.makeRequest<string>('eth_gasPrice');
      
      if (response.error) {
        throw new Error(response.error.message);
      }
      
      if (!response.result) {
        throw new Error('No result returned');
      }

      const gasPriceWei = BigInt(response.result);
      const gasPriceGwei = Number(gasPriceWei) / 1e9;
      
      console.log(`${colors.green}✓${colors.reset} Current gas price: ${gasPriceGwei.toFixed(2)} Gwei`);
      console.log(`  Response time: ${response.responseTime}ms`);

      this.md(`### eth_gasPrice`);
      this.md(`- **Result:** ✅ Gas price: ${gasPriceGwei.toFixed(2)} Gwei`);
      this.md(`- **Response time:** ${response.responseTime}ms`);
      this.md();

      return true;
    } catch (error) {
      console.log(`${colors.red}✗ Failed: ${(error as Error).message}${colors.reset}`);
      this.md(`### eth_gasPrice`);
      this.md(`- **Result:** ❌ Failed: ${(error as Error).message}`);
      this.md();
      return false;
    }
  }

  public async runAllTests(): Promise<TestResult> {
    console.log(`${colors.bright}${colors.blue}═══════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.blue}         Ethereum RPC Endpoint Tester${colors.reset}`);
    console.log(`${colors.bright}${colors.blue}═══════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.cyan}RPC URL: ${this.rpcUrl}${colors.reset}`);
    console.log(`${colors.cyan}Protocol: ${this.isHttps ? 'HTTPS' : 'HTTP'}${colors.reset}`);
    
    interface Test {
      name: string;
      fn: () => Promise<boolean>;
    }

    const tests: Test[] = [
      { name: 'eth_chainId', fn: () => this.testChainId() },
      { name: 'eth_blockNumber', fn: () => this.testBlockNumber() },
      { name: 'eth_getBalance', fn: () => this.testGetBalance() },
      { name: 'eth_feeHistory', fn: () => this.testFeeHistory() },
      { name: 'eth_gasPrice', fn: () => this.testGasPrice() },
      { name: 'eth_getTransactionByHash', fn: () => this.testGetTransactionByHash() }
    ];
    
    const results: TestResult = {
      passed: 0,
      failed: 0,
      tests: {}
    };
    
    for (const test of tests) {
      try {
        const passed = await test.fn();
        results.tests[test.name] = passed;
        if (passed) {
          results.passed++;
        } else {
          results.failed++;
        }
      } catch (error) {
        console.log(`${colors.red}✗ Test ${test.name} crashed: ${(error as Error).message}${colors.reset}`);
        results.tests[test.name] = false;
        results.failed++;
      }
    }
    
    console.log(`\n${colors.bright}${colors.blue}═══════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}                    SUMMARY${colors.reset}`);
    console.log(`${colors.bright}${colors.blue}═══════════════════════════════════════════════════════${colors.reset}`);
    
    console.log(`${colors.green}Passed: ${results.passed}${colors.reset} | ${colors.red}Failed: ${results.failed}${colors.reset}`);
    
    if (this.results.chainId) {
      console.log(`\n${colors.cyan}Chain ID:${colors.reset} ${this.results.chainId}`);
    }
    
    if (this.results.blockNumber) {
      console.log(`${colors.cyan}Current Block:${colors.reset} ${this.results.blockNumber}`);
    }
    
    if (this.results.eip1559 !== undefined) {
      console.log(`${colors.cyan}Gas Model:${colors.reset} ${this.results.eip1559 ? 'EIP-1559 (Dynamic fees)' : 'Legacy (Fixed gas price)'}`);
    }
    
    if (results.passed === tests.length) {
      console.log(`\n${colors.green}${colors.bright}✓ All tests passed! RPC endpoint is fully functional.${colors.reset}`);
    } else if (results.passed > 0) {
      console.log(`\n${colors.yellow}${colors.bright}⚠ Some tests failed. RPC endpoint is partially functional.${colors.reset}`);
    } else {
      console.log(`\n${colors.red}${colors.bright}✗ All tests failed. RPC endpoint may be down or misconfigured.${colors.reset}`);
    }

    // Write all responses to test.json
    const outputPath = path.join(path.dirname(process.argv[1] || '.'), 'test.json');
    fs.writeFileSync(outputPath, JSON.stringify(this.responseLog, null, 2));
    console.log(`\n${colors.cyan}Response log written to ${outputPath}${colors.reset}`);

    // Write markdown report
    const now = new Date();
    const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const chainLabel = (this.results.chainName || 'unknown').toLowerCase().replace(/\s+/g, '-');
    const reportsDir = path.join(path.dirname(process.argv[1] || '.'), 'reports');
    if (!fs.existsSync(reportsDir)) {
      fs.mkdirSync(reportsDir);
    }
    const mdPath = path.join(reportsDir, `${chainLabel}_${timestamp}.md`);

    const gasModel = this.results.eip1559 !== undefined
      ? (this.results.eip1559 ? 'EIP-1559 (Dynamic fees)' : 'Legacy (Fixed gas price)')
      : 'Unknown';

    const header = [
      `# RPC Test Report — ${this.results.chainName || 'Unknown Chain'}`,
      '',
      `| Field | Value |`,
      `|-------|-------|`,
      `| **Date** | ${now.toUTCString()} |`,
      `| **RPC URL** | \`${this.rpcUrl}\` |`,
      `| **Protocol** | ${this.isHttps ? 'HTTPS' : 'HTTP'} |`,
      `| **Chain ID** | ${this.results.chainId ?? 'N/A'} |`,
      `| **Block** | ${this.results.blockNumber ?? 'N/A'} |`,
      `| **Gas Model** | ${gasModel} |`,
      `| **Passed** | ${results.passed} |`,
      `| **Failed** | ${results.failed} |`,
      '',
      `## Test Results`,
      '',
    ];

    const mdContent = [...header, ...this.markdownLines].join('\n');
    fs.writeFileSync(mdPath, mdContent);
    console.log(`${colors.cyan}Markdown report written to ${mdPath}${colors.reset}`);

    return results;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    console.log(`${colors.bright}Usage:${colors.reset}`);
    console.log(`  ts-node rpc-tester.ts <RPC_URL> [expected_chain_id]`);
    console.log(`\n${colors.bright}Examples:${colors.reset}`);
    console.log(`  ts-node rpc-tester.ts https://eth-mainnet.g.alchemy.com/v2/YOUR_API_KEY`);
    console.log(`  ts-node rpc-tester.ts http://localhost:8545 1`);
    console.log(`  ts-node rpc-tester.ts https://rpc.ankr.com/eth 1`);
    console.log(`\n${colors.bright}Or compile and run:${colors.reset}`);
    console.log(`  tsc rpc-tester.ts && node rpc-tester.js <RPC_URL>`);
    process.exit(1);
  }
  
  const rpcUrl = args[0];
  const expectedChainId = args[1] ? parseInt(args[1]) : null;
  
  // Validate URL
  try {
    new URL(rpcUrl!);
  } catch (error) {
    console.error(`${colors.red}Invalid URL: ${rpcUrl}${colors.reset}`);
    process.exit(1);
  }
  
  const tester = new RPCTester(rpcUrl!, expectedChainId);
  
  try {
    const results = await tester.runAllTests();
    process.exit(results.failed > 0 ? 1 : 0);
  } catch (error) {
    console.error(`${colors.red}Fatal error: ${(error as Error).message}${colors.reset}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}