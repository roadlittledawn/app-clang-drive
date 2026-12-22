import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

/** Reads an SSM SecureString once per process and caches it. */
export function ssmSecret(name: string, region: string, client: Pick<SSMClient, "send"> = new SSMClient({ region })) {
  let pending: Promise<string> | undefined;
  return (): Promise<string> => {
    pending ??= client
      .send(new GetParameterCommand({ Name: name, WithDecryption: true }))
      .then((out) => {
        const value = out.Parameter?.Value;
        if (!value) throw new Error(`SSM parameter ${name} is empty`);
        return value;
      })
      .catch((err: unknown) => {
        pending = undefined;
        throw err;
      });
    return pending;
  };
}
