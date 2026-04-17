import { Keypair, Connection, PublicKey, TransactionMessage, VersionedTransaction, TransactionInstruction, SystemProgram, SendTransactionError } from "@solana/web3.js";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID, createTransferInstruction } from "@solana/spl-token";
import crypto from "crypto";

const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

function getEncryptionKey(): Buffer {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) throw new Error("ENCRYPTION_KEY env var is required for agent keypair encryption");
  return Buffer.from(key.padEnd(32, "0").slice(0, 32), "utf8");
}

export function generateAgentKeypair(): {
  pubkey: string;
  encryptedKeypair: string;
} {
  const keypair = Keypair.generate();
  const pubkey = keypair.publicKey.toBase58();
  const secretKey = Buffer.from(keypair.secretKey);

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", key, iv);
  const encrypted = Buffer.concat([cipher.update(secretKey), cipher.final()]);

  return {
    pubkey,
    encryptedKeypair: Buffer.concat([iv, encrypted]).toString("base64"),
  };
}

export function decryptAgentKeypair(encryptedKeypair: string): Keypair {
  const key = getEncryptionKey();
  const raw = Buffer.from(encryptedKeypair, "base64");
  const iv = raw.subarray(0, 16);
  const encrypted = raw.subarray(16);

  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  const secretKey = Buffer.concat([decipher.update(encrypted), decipher.final()]);

  return Keypair.fromSecretKey(new Uint8Array(secretKey));
}

export async function signAndSendTransactionWithKeypair(
  keypair: Keypair,
  instructions: TransactionInstruction[],
  rpcUrl: string,
): Promise<{ signature: string; error?: string }> {
  const connection = new Connection(rpcUrl, "confirmed");

  try {
    const { value: blockhashResponse } = await connection.getLatestBlockhashAndContext("confirmed");
    const blockhash = blockhashResponse.blockhash;
    const lastValidBlockHeight = blockhashResponse.lastValidBlockHeight;

    const messageV0 = new TransactionMessage({
      payerKey: keypair.publicKey,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message();

    const transaction = new VersionedTransaction(messageV0);
    transaction.sign([keypair]);

    const signature = await connection.sendRawTransaction(
      transaction.serialize(),
      { skipPreflight: false, maxRetries: 3 }
    );

    try {
      await connection.confirmTransaction(
        { signature, blockhash, lastValidBlockHeight },
        "confirmed"
      );
    } catch {
      // Submitted but confirmation timed out
    }

    return { signature };
  } catch (err: any) {
    if (err instanceof SendTransactionError) {
      const logs = err.logs ?? [];
      return { signature: "", error: logs.join("\n") || err.message };
    }
    return { signature: "", error: err.message ?? "Unknown error" };
  }
}

export async function transferUsdcFromAgent(
  agentKeypair: Keypair,
  toAddress: string,
  amountUsd: number,
  rpcUrl: string,
): Promise<{ signature: string; error?: string }> {
  const connection = new Connection(rpcUrl, "confirmed");
  const toPubkey = new PublicKey(toAddress);

  const agentAta = await getAssociatedTokenAddress(USDC_MINT, agentKeypair.publicKey);
  const toAta = await getAssociatedTokenAddress(USDC_MINT, toPubkey);

  const amountLamports = BigInt(Math.round(amountUsd * 1_000_000));

  const instruction = createTransferInstruction(
    agentAta,
    toAta,
    agentKeypair.publicKey,
    amountLamports,
    [],
    TOKEN_PROGRAM_ID
  );

  return signAndSendTransactionWithKeypair(agentKeypair, [instruction], rpcUrl);
}