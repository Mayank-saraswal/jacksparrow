// The former all-tenant watch command cannot prove enrollment, current
// subscription, or authenticated delivery. Fail before loading any account,
// .env file or provider client. This hold has no environment override.
console.error("Gmail watch registration is held pending verified enrollment.");
process.exitCode = 1;
