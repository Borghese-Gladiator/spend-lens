export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { sharedCtx } = await import("./server/api");
  await sharedCtx();
}
