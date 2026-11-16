declare module 'mammoth' {
  export interface ExtractResult {
    value: string
    messages: unknown[]
  }

  const mammoth: {
    extractRawText(input: { buffer: Buffer }): Promise<ExtractResult>
  }

  export default mammoth
}
