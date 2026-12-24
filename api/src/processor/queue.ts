import { SendMessageBatchCommand, SQSClient } from "@aws-sdk/client-sqs";

/** Where files wait to be processed. One message per file: { itemId }. */
export interface ProcessingQueue {
  enqueue(itemIds: string[]): Promise<void>;
}

/** The SQS queue (docs/architecture.md: "A processing run"). Sends in batches of 10, the most SQS takes. */
export class SqsProcessingQueue implements ProcessingQueue {
  constructor(
    private readonly sqs: Pick<SQSClient, "send">,
    private readonly queueUrl: string,
  ) {}

  async enqueue(itemIds: string[]): Promise<void> {
    for (let i = 0; i < itemIds.length; i += 10) {
      const batch = itemIds.slice(i, i + 10);
      const out = await this.sqs.send(
        new SendMessageBatchCommand({
          QueueUrl: this.queueUrl,
          Entries: batch.map((itemId, n) => ({ Id: String(n), MessageBody: JSON.stringify({ itemId }) })),
        }),
      );
      if (out.Failed?.length) throw new Error(`SQS refused ${out.Failed.length} of ${batch.length} messages (${out.Failed[0]!.Code})`);
    }
  }
}

export const createSqsQueue = (queueUrl: string, region: string) => new SqsProcessingQueue(new SQSClient({ region }), queueUrl);
