# Source before any Solana/Anchor command:  source tools/env.sh
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
# Host Rust (1.95) cannot link against the macOS 27 SDK; pin the 15 SDK for build scripts.
export SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk
