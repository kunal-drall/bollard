/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/bollard_v2.json`.
 */
export type BollardV2 = {
  "address": "ARYXsv8s5kXTSdjxUYBaB1RPHDNwhmbR6AAiUbrVcmv1",
  "metadata": {
    "name": "bollardV2",
    "version": "0.2.0",
    "spec": "0.1.0",
    "description": "Bollard v2: part-secured stablecoin credit lines funded by Senior and Fender tranches, with multi-asset collateral, epoch redemptions and a full line lifecycle"
  },
  "instructions": [
    {
      "name": "activateLine",
      "discriminator": [
        50,
        177,
        19,
        158,
        126,
        53,
        83,
        131
      ],
      "accounts": [
        {
          "name": "line",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "addCollateralAsset",
      "discriminator": [
        234,
        244,
        84,
        94,
        7,
        49,
        94,
        14
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "mint"
        },
        {
          "name": "asset",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108,
                  95,
                  97,
                  115,
                  115,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "recoveryVault",
          "docs": [
            "(not created for the pool's own stable mint, whose seizures go to the cash vault)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  118,
                  101,
                  114,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "docs": [
            "Token program that owns `mint`."
          ]
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "feedId",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "haircutBps",
          "type": "u16"
        },
        {
          "name": "maxShareBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "approveLine",
      "discriminator": [
        59,
        82,
        243,
        179,
        167,
        11,
        49,
        109
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "application"
          ]
        },
        {
          "name": "application",
          "writable": true
        },
        {
          "name": "line",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  110,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "pool.line_count",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "cancelChange",
      "discriminator": [
        100,
        30,
        4,
        148,
        3,
        244,
        243,
        168
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "relations": [
            "change"
          ]
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "cancelRedeem",
      "discriminator": [
        111,
        76,
        232,
        50,
        39,
        175,
        48,
        242
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "request"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "request"
          ]
        },
        {
          "name": "seniorMint"
        },
        {
          "name": "seniorEscrow",
          "writable": true
        },
        {
          "name": "ownerShares",
          "writable": true
        },
        {
          "name": "request",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  100,
                  101,
                  101,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claimRedeem",
      "discriminator": [
        125,
        14,
        137,
        237,
        160,
        63,
        225,
        226
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "request"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "request"
          ]
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "ownerStable",
          "writable": true
        },
        {
          "name": "request",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  100,
                  101,
                  101,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "epoch",
          "docs": [
            "The epoch `request.epoch` when it has been processed (optional: pass none to",
            "only pay out what is already settled). Later epochs go in remaining accounts."
          ],
          "optional": true
        },
        {
          "name": "stableTokenProgram"
        }
      ],
      "args": [
        {
          "name": "minPayout",
          "type": "u64"
        }
      ]
    },
    {
      "name": "closeLine",
      "discriminator": [
        190,
        199,
        74,
        153,
        43,
        6,
        153,
        125
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "The borrower or the Risk Council."
          ],
          "signer": true
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "councilRestore",
      "discriminator": [
        192,
        109,
        193,
        167,
        17,
        73,
        143,
        225
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "crank",
      "discriminator": [
        0,
        232,
        3,
        195,
        124,
        117,
        105,
        53
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "declareDefault",
      "discriminator": [
        111,
        69,
        178,
        74,
        121,
        205,
        118,
        251
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "lender",
          "writable": true,
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "shareMint",
          "writable": true
        },
        {
          "name": "lenderStable",
          "writable": true
        },
        {
          "name": "lenderShares",
          "docs": [
            "`share_token_program`, created if needed (ATA program `CreateIdempotent`).",
            "A Fender deposit inside a lockup mints to the escrow instead and leaves it",
            "untouched, except in a gated pool: there every Fender deposit, locked or",
            "not, needs this account already thawed through Token ACL",
            "(`ShareAccountFrozen`), so only allowlisted wallets can deposit."
          ],
          "writable": true
        },
        {
          "name": "fenderEscrow",
          "writable": true
        },
        {
          "name": "fenderLock",
          "docs": [
            "the pool has a lockup. Pass it on every deposit."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  110,
                  100,
                  101,
                  114,
                  95,
                  108,
                  111,
                  99,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "lender"
              }
            ]
          }
        },
        {
          "name": "attestation",
          "docs": [
            "`[\"attestation\", pool.credential, schema, lender]` under SAS), checked in",
            "the handler. Needed only when the pool sets a schema for the tranche."
          ],
          "optional": true
        },
        {
          "name": "stableTokenProgram"
        },
        {
          "name": "shareTokenProgram",
          "docs": [
            "SPL Token for Senior; `pool.fender_token_program` for Fender."
          ]
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "tranche",
          "type": "u8"
        },
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "minShares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "draw",
      "discriminator": [
        61,
        40,
        62,
        184,
        31,
        176,
        24,
        130
      ],
      "accounts": [
        {
          "name": "borrower",
          "signer": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "destination",
          "docs": [
            "Must be a stable-mint token account owned by the line's draw wallet."
          ],
          "writable": true
        },
        {
          "name": "stableTokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "executeChange",
      "discriminator": [
        104,
        53,
        136,
        238,
        82,
        222,
        200,
        42
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "change"
          ]
        },
        {
          "name": "target",
          "docs": [
            "0-10; the Pool itself for the Pool kinds 11-16. Checked in the handler."
          ],
          "writable": true
        },
        {
          "name": "change",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "gateFender",
      "discriminator": [
        168,
        43,
        168,
        71,
        27,
        46,
        119,
        130
      ],
      "accounts": [
        {
          "name": "authority",
          "docs": [
            "Risk Council: pays for the Token ACL config and the gate's extra metas."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool"
        },
        {
          "name": "fenderMint",
          "writable": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "mintConfig",
          "docs": [
            "and the gate verify the address."
          ],
          "writable": true
        },
        {
          "name": "extraMetas",
          "docs": [
            "fender_mint]`; the gate verifies the address."
          ],
          "writable": true
        },
        {
          "name": "tokenAclProgram",
          "address": "TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP"
        },
        {
          "name": "gateProgram",
          "address": "GATEzzqxhJnsWF6vHRsgtixxSB8PaQdcqGEVTEHWiULz"
        },
        {
          "name": "tokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initializePool",
      "discriminator": [
        95,
        180,
        10,
        172,
        84,
        174,
        232,
        40
      ],
      "accounts": [
        {
          "name": "deployer",
          "docs": [
            "The program's upgrade authority (read from ProgramData); pays all rent."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "programData",
          "docs": [
            "authority checked in the handler)."
          ]
        },
        {
          "name": "stableMint",
          "docs": [
            "The pool's stablecoin: a 6-decimal mint under SPL Token or Token-2022."
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "stableMint"
              }
            ]
          }
        },
        {
          "name": "cashVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "seniorMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  110,
                  105,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "fenderMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  110,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "seniorEscrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  110,
                  105,
                  111,
                  114,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "fenderEscrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  110,
                  100,
                  101,
                  114,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "stableTokenProgram",
          "docs": [
            "Token program that owns `stable_mint`."
          ]
        },
        {
          "name": "tokenProgram",
          "docs": [
            "Classic SPL Token, for the Senior mint and escrow."
          ],
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "fenderTokenProgram",
          "docs": [
            "Token program for the Fender mint and escrow: SPL Token, or Token-2022 when gated."
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "initPoolParams"
            }
          }
        }
      ]
    },
    {
      "name": "markRecovery",
      "discriminator": [
        73,
        145,
        154,
        145,
        177,
        12,
        45,
        248
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "asset"
          ]
        },
        {
          "name": "asset",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "openLine",
      "discriminator": [
        99,
        104,
        130,
        198,
        128,
        34,
        27,
        208
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "line",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  110,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "pool.line_count",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "borrower",
          "type": "pubkey"
        },
        {
          "name": "terms",
          "type": {
            "defined": {
              "name": "lineTerms"
            }
          }
        }
      ]
    },
    {
      "name": "postAttestation",
      "discriminator": [
        12,
        75,
        255,
        83,
        59,
        171,
        141,
        27
      ],
      "accounts": [
        {
          "name": "harbormaster",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "equity",
          "type": "u64"
        },
        {
          "name": "reportHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "postCollateral",
      "discriminator": [
        124,
        252,
        97,
        53,
        118,
        194,
        88,
        112
      ],
      "accounts": [
        {
          "name": "payer",
          "docs": [
            "Pays for the vault the first time this asset is posted to the line."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line",
            "asset"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "asset"
        },
        {
          "name": "mint",
          "relations": [
            "asset"
          ]
        },
        {
          "name": "collateralVault",
          "docs": [
            "the first time the asset is posted."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "line"
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "source",
          "writable": true
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "processEpoch",
      "discriminator": [
        115,
        194,
        215,
        160,
        113,
        154,
        81,
        5
      ],
      "accounts": [
        {
          "name": "payer",
          "docs": [
            "Pays for the Epoch account (only created when shares were queued)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "seniorMint",
          "writable": true
        },
        {
          "name": "seniorEscrow",
          "writable": true
        },
        {
          "name": "epoch",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  112,
                  111,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "pool.epoch_id",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "queueChange",
      "discriminator": [
        86,
        150,
        134,
        232,
        202,
        133,
        157,
        253
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "target",
          "docs": [
            "deserialized and checked in the handler; for the Pool kinds (11-16), the",
            "new key itself (any address; the system program id = none)."
          ]
        },
        {
          "name": "change",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  104,
                  97,
                  110,
                  103,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "pool.change_count",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "kind",
          "type": {
            "defined": {
              "name": "changeKind"
            }
          }
        },
        {
          "name": "value",
          "type": "u64"
        }
      ]
    },
    {
      "name": "recordRecovery",
      "discriminator": [
        53,
        75,
        21,
        95,
        180,
        26,
        115,
        168
      ],
      "accounts": [
        {
          "name": "authority",
          "docs": [
            "Risk Council: pays the proceeds in and releases the seized tokens."
          ],
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "asset"
          ]
        },
        {
          "name": "asset",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "asset"
          ]
        },
        {
          "name": "recoveryVault",
          "writable": true,
          "relations": [
            "asset"
          ]
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "source",
          "writable": true
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "stableTokenProgram"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "proceeds",
          "type": "u64"
        }
      ]
    },
    {
      "name": "redeem",
      "discriminator": [
        184,
        12,
        86,
        149,
        70,
        196,
        97,
        225
      ],
      "accounts": [
        {
          "name": "lender",
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "seniorMint"
        },
        {
          "name": "fenderMint",
          "writable": true
        },
        {
          "name": "lenderShares",
          "docs": [
            "lender's signature and rejects a mint mismatch."
          ],
          "writable": true
        },
        {
          "name": "lenderStable",
          "writable": true
        },
        {
          "name": "stableTokenProgram"
        },
        {
          "name": "fenderTokenProgram",
          "docs": [
            "The Fender mint's token program (`pool.fender_token_program`)."
          ]
        }
      ],
      "args": [
        {
          "name": "tranche",
          "type": "u8"
        },
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minPayout",
          "type": "u64"
        }
      ]
    },
    {
      "name": "rejectLine",
      "discriminator": [
        64,
        42,
        46,
        30,
        143,
        243,
        36,
        118
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "relations": [
            "application"
          ]
        },
        {
          "name": "application",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "removeRole",
      "discriminator": [
        74,
        69,
        168,
        163,
        248,
        3,
        130,
        0
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "role",
          "type": "u8"
        }
      ]
    },
    {
      "name": "repay",
      "discriminator": [
        234,
        103,
        67,
        82,
        208,
        234,
        219,
        166
      ],
      "accounts": [
        {
          "name": "payer",
          "signer": true
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "source",
          "writable": true
        },
        {
          "name": "stableTokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "requestLine",
      "discriminator": [
        6,
        137,
        100,
        239,
        45,
        184,
        242,
        40
      ],
      "accounts": [
        {
          "name": "borrower",
          "writable": true,
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "application",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  112,
                  112,
                  108,
                  105,
                  99,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "pool.application_count",
                "account": "pool"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "terms",
          "type": {
            "defined": {
              "name": "lineTerms"
            }
          }
        }
      ]
    },
    {
      "name": "requestRedeem",
      "discriminator": [
        105,
        49,
        44,
        38,
        207,
        241,
        33,
        173
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "seniorMint"
        },
        {
          "name": "ownerShares",
          "writable": true
        },
        {
          "name": "seniorEscrow",
          "writable": true
        },
        {
          "name": "request",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  100,
                  101,
                  101,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setPaused",
      "discriminator": [
        91,
        60,
        125,
        192,
        176,
        225,
        166,
        218
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "Guardian or Risk Council (pool authority)."
          ],
          "signer": true
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "deposits",
          "type": "bool"
        },
        {
          "name": "draws",
          "type": "bool"
        }
      ]
    },
    {
      "name": "setShareMetadata",
      "discriminator": [
        106,
        202,
        192,
        212,
        13,
        208,
        211,
        35
      ],
      "accounts": [
        {
          "name": "authority",
          "docs": [
            "Risk Council: pays for the metadata account and becomes its update authority."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "docs": [
            "Mint authority of both share mints; signs the Metaplex CPI as a PDA."
          ]
        },
        {
          "name": "shareMint",
          "docs": [
            "The pool's Senior (tranche 0) or Fender (tranche 1) mint."
          ]
        },
        {
          "name": "metadata",
          "docs": [
            "Metaplex metadata PDA of `share_mint`, created or updated by Token Metadata."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "const",
                "value": [
                  11,
                  112,
                  101,
                  177,
                  227,
                  209,
                  124,
                  69,
                  56,
                  157,
                  82,
                  127,
                  107,
                  4,
                  195,
                  205,
                  88,
                  184,
                  108,
                  115,
                  26,
                  160,
                  253,
                  181,
                  73,
                  182,
                  209,
                  188,
                  3,
                  248,
                  41,
                  70
                ]
              },
              {
                "kind": "account",
                "path": "shareMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                11,
                112,
                101,
                177,
                227,
                209,
                124,
                69,
                56,
                157,
                82,
                127,
                107,
                4,
                195,
                205,
                88,
                184,
                108,
                115,
                26,
                160,
                253,
                181,
                73,
                182,
                209,
                188,
                3,
                248,
                41,
                70
              ]
            }
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenMetadataProgram",
          "address": "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "tranche",
          "type": "u8"
        },
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "symbol",
          "type": "string"
        },
        {
          "name": "uri",
          "type": "string"
        }
      ]
    },
    {
      "name": "tighten",
      "discriminator": [
        123,
        119,
        90,
        10,
        140,
        44,
        191,
        123
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "Harbormaster or Risk Council (pool authority)."
          ],
          "signer": true
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "action",
          "type": "u8"
        },
        {
          "name": "value",
          "type": "u16"
        }
      ]
    },
    {
      "name": "tightenAsset",
      "discriminator": [
        77,
        167,
        118,
        211,
        62,
        84,
        192,
        120
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "Harbormaster or Risk Council (pool authority)."
          ],
          "signer": true
        },
        {
          "name": "pool",
          "relations": [
            "asset"
          ]
        },
        {
          "name": "asset",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "action",
          "type": "u8"
        },
        {
          "name": "value",
          "type": "u16"
        }
      ]
    },
    {
      "name": "unlockFender",
      "discriminator": [
        235,
        136,
        146,
        197,
        168,
        121,
        214,
        166
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "fenderLock"
          ]
        },
        {
          "name": "pool",
          "relations": [
            "fenderLock"
          ]
        },
        {
          "name": "fenderMint"
        },
        {
          "name": "fenderEscrow",
          "writable": true
        },
        {
          "name": "fenderLock",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  110,
                  100,
                  101,
                  114,
                  95,
                  108,
                  111,
                  99,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerShares",
          "docs": [
            "program), created if needed. A gated Fender account must be thawed first."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "docs": [
            "The Fender mint's token program (`pool.fender_token_program`)."
          ]
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "withdrawCollateral",
      "discriminator": [
        115,
        135,
        168,
        106,
        139,
        214,
        138,
        150
      ],
      "accounts": [
        {
          "name": "borrower",
          "signer": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "line",
            "asset"
          ]
        },
        {
          "name": "line",
          "writable": true
        },
        {
          "name": "asset"
        },
        {
          "name": "mint",
          "relations": [
            "asset"
          ]
        },
        {
          "name": "collateralVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "line"
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawFees",
      "discriminator": [
        198,
        212,
        171,
        109,
        144,
        215,
        174,
        89
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "pool"
          ]
        },
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "stableMint"
        },
        {
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "destination",
          "docs": [
            "A stable-mint token account owned by the authority."
          ],
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "stableTokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "collateralAsset",
      "discriminator": [
        254,
        180,
        112,
        90,
        72,
        6,
        245,
        149
      ]
    },
    {
      "name": "epoch",
      "discriminator": [
        93,
        83,
        120,
        89,
        151,
        138,
        152,
        108
      ]
    },
    {
      "name": "fenderLock",
      "discriminator": [
        150,
        82,
        179,
        37,
        97,
        161,
        85,
        62
      ]
    },
    {
      "name": "line",
      "discriminator": [
        15,
        73,
        125,
        153,
        180,
        13,
        80,
        187
      ]
    },
    {
      "name": "lineApplication",
      "discriminator": [
        219,
        211,
        93,
        77,
        89,
        141,
        95,
        75
      ]
    },
    {
      "name": "pendingChange",
      "discriminator": [
        232,
        183,
        176,
        196,
        15,
        195,
        115,
        147
      ]
    },
    {
      "name": "pool",
      "discriminator": [
        241,
        154,
        109,
        4,
        17,
        177,
        109,
        188
      ]
    },
    {
      "name": "redeemRequest",
      "discriminator": [
        103,
        82,
        139,
        51,
        199,
        234,
        111,
        115
      ]
    }
  ],
  "events": [
    {
      "name": "attestationPosted",
      "discriminator": [
        142,
        97,
        81,
        56,
        69,
        155,
        19,
        243
      ]
    },
    {
      "name": "changeExecuted",
      "discriminator": [
        50,
        115,
        8,
        12,
        139,
        8,
        191,
        26
      ]
    },
    {
      "name": "changeQueued",
      "discriminator": [
        232,
        143,
        80,
        230,
        125,
        117,
        169,
        213
      ]
    },
    {
      "name": "collateralAssetSet",
      "discriminator": [
        106,
        198,
        134,
        31,
        80,
        1,
        246,
        90
      ]
    },
    {
      "name": "collateralPosted",
      "discriminator": [
        133,
        193,
        58,
        199,
        229,
        183,
        154,
        206
      ]
    },
    {
      "name": "collateralSeized",
      "discriminator": [
        165,
        149,
        146,
        90,
        242,
        23,
        11,
        168
      ]
    },
    {
      "name": "collateralWithdrawn",
      "discriminator": [
        51,
        224,
        133,
        106,
        74,
        173,
        72,
        82
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "drawn",
      "discriminator": [
        87,
        120,
        94,
        189,
        167,
        148,
        44,
        221
      ]
    },
    {
      "name": "epochProcessed",
      "discriminator": [
        18,
        238,
        2,
        247,
        238,
        178,
        94,
        138
      ]
    },
    {
      "name": "factorChanged",
      "discriminator": [
        37,
        92,
        21,
        82,
        251,
        100,
        131,
        174
      ]
    },
    {
      "name": "feesWithdrawn",
      "discriminator": [
        234,
        15,
        0,
        119,
        148,
        241,
        40,
        21
      ]
    },
    {
      "name": "fenderGated",
      "discriminator": [
        16,
        187,
        22,
        104,
        131,
        205,
        166,
        69
      ]
    },
    {
      "name": "fenderUnlocked",
      "discriminator": [
        85,
        16,
        17,
        14,
        167,
        250,
        252,
        152
      ]
    },
    {
      "name": "lineDecided",
      "discriminator": [
        57,
        53,
        81,
        65,
        190,
        50,
        227,
        44
      ]
    },
    {
      "name": "lineDefaulted",
      "discriminator": [
        156,
        159,
        76,
        128,
        175,
        12,
        160,
        18
      ]
    },
    {
      "name": "lineOpened",
      "discriminator": [
        200,
        206,
        237,
        128,
        16,
        167,
        83,
        72
      ]
    },
    {
      "name": "lineRequested",
      "discriminator": [
        160,
        73,
        85,
        69,
        91,
        169,
        111,
        54
      ]
    },
    {
      "name": "lineStateChanged",
      "discriminator": [
        79,
        113,
        240,
        247,
        121,
        205,
        221,
        7
      ]
    },
    {
      "name": "lossRebooked",
      "discriminator": [
        80,
        131,
        247,
        149,
        66,
        152,
        104,
        218
      ]
    },
    {
      "name": "pauseSet",
      "discriminator": [
        175,
        57,
        198,
        136,
        192,
        66,
        204,
        73
      ]
    },
    {
      "name": "poolInitialized",
      "discriminator": [
        100,
        118,
        173,
        87,
        12,
        198,
        254,
        229
      ]
    },
    {
      "name": "recoveryMarked",
      "discriminator": [
        198,
        50,
        240,
        175,
        40,
        151,
        226,
        70
      ]
    },
    {
      "name": "recoveryRecorded",
      "discriminator": [
        38,
        18,
        5,
        99,
        23,
        64,
        59,
        246
      ]
    },
    {
      "name": "redeemClaimed",
      "discriminator": [
        231,
        232,
        232,
        163,
        197,
        45,
        47,
        145
      ]
    },
    {
      "name": "redeemRequested",
      "discriminator": [
        5,
        130,
        67,
        249,
        243,
        168,
        11,
        88
      ]
    },
    {
      "name": "redeemed",
      "discriminator": [
        14,
        29,
        183,
        71,
        31,
        165,
        107,
        38
      ]
    },
    {
      "name": "repaid",
      "discriminator": [
        38,
        248,
        231,
        7,
        150,
        164,
        172,
        23
      ]
    },
    {
      "name": "roleRemoved",
      "discriminator": [
        133,
        35,
        214,
        234,
        203,
        157,
        203,
        53
      ]
    },
    {
      "name": "shareMetadataSet",
      "discriminator": [
        40,
        99,
        178,
        110,
        127,
        67,
        58,
        252
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Signer is not allowed to perform this action"
    },
    {
      "code": 6001,
      "name": "invalidState",
      "msg": "Line or pool is not in a state that allows this action"
    },
    {
      "code": 6002,
      "name": "invalidParams",
      "msg": "Invalid parameters"
    },
    {
      "code": 6003,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6004,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6005,
      "name": "invalidTranche",
      "msg": "Tranche must be 0 (Senior) or 1 (Fender) and match the share mint"
    },
    {
      "code": 6006,
      "name": "wrongMint",
      "msg": "Wrong mint or token account"
    },
    {
      "code": 6007,
      "name": "durableNonceForbidden",
      "msg": "Authority instructions cannot be sent with a durable nonce"
    },
    {
      "code": 6008,
      "name": "depositsPaused",
      "msg": "Deposits are paused"
    },
    {
      "code": 6009,
      "name": "subordinationBreached",
      "msg": "Fender would fall below its minimum share of pool value"
    },
    {
      "code": 6010,
      "name": "trancheWipedOut",
      "msg": "Tranche value is zero while shares are outstanding"
    },
    {
      "code": 6011,
      "name": "insufficientLiquidity",
      "msg": "Not enough free cash in the pool"
    },
    {
      "code": 6012,
      "name": "lineNotActive",
      "msg": "Draw check 1: line is not Active"
    },
    {
      "code": 6013,
      "name": "lineMatured",
      "msg": "Draw check 2: line has reached maturity"
    },
    {
      "code": 6014,
      "name": "drawsPaused",
      "msg": "Draw check 3: draws are paused"
    },
    {
      "code": 6015,
      "name": "exceedsAvailableLimit",
      "msg": "Draw check 4: principal would exceed limit x available factor"
    },
    {
      "code": 6016,
      "name": "insufficientCollateral",
      "msg": "Draw check 5: collateral value below the minimum collateral ratio"
    },
    {
      "code": 6017,
      "name": "staleAttestation",
      "msg": "Draw check 6: attestation is older than the maximum age"
    },
    {
      "code": 6018,
      "name": "equityCovenantBreached",
      "msg": "Draw check 7: attested equity is below the covenant minimum"
    },
    {
      "code": 6019,
      "name": "exceedsFenderCover",
      "msg": "Draw check 8: unsecured exposure would exceed Fender value"
    },
    {
      "code": 6020,
      "name": "belowCashBuffer",
      "msg": "Draw check 9: pool cash would fall below the buffer"
    },
    {
      "code": 6021,
      "name": "invalidDrawDestination",
      "msg": "Destination must be a stable-mint account owned by the line's draw wallet"
    },
    {
      "code": 6022,
      "name": "timelockNotElapsed",
      "msg": "Timelock has not elapsed"
    },
    {
      "code": 6023,
      "name": "cannotLoosen",
      "msg": "Harbormaster actions can only tighten"
    },
    {
      "code": 6024,
      "name": "factorBelowFloor",
      "msg": "Available factor cannot go below 2000 bps"
    },
    {
      "code": 6025,
      "name": "changeAlreadyExecuted",
      "msg": "Change was already executed"
    },
    {
      "code": 6026,
      "name": "insufficientFees",
      "msg": "Amount exceeds fees owed"
    },
    {
      "code": 6027,
      "name": "invalidSysvar",
      "msg": "Malformed instructions sysvar"
    },
    {
      "code": 6028,
      "name": "reportMemoMissing",
      "msg": "No Memo in this transaction hashes to report_hash"
    },
    {
      "code": 6029,
      "name": "useRedemptionQueue",
      "msg": "Senior redeems through request_redeem and epochs"
    },
    {
      "code": 6030,
      "name": "redemptionWindowClosed",
      "msg": "Fender redemptions are only open inside a redemption window"
    },
    {
      "code": 6031,
      "name": "fenderLocked",
      "msg": "Fender shares are still inside their lockup"
    },
    {
      "code": 6032,
      "name": "seniorQueueFirst",
      "msg": "Committed Senior redemptions must be covered first"
    },
    {
      "code": 6033,
      "name": "epochNotEnded",
      "msg": "The redemption epoch has not ended"
    },
    {
      "code": 6034,
      "name": "settleRequestFirst",
      "msg": "Settle the request's processed epochs (claim_redeem) first"
    },
    {
      "code": 6035,
      "name": "nothingToClaim",
      "msg": "Nothing to claim"
    },
    {
      "code": 6036,
      "name": "invalidEpoch",
      "msg": "Epoch account does not match the request"
    },
    {
      "code": 6037,
      "name": "unsupportedMint",
      "msg": "Mint uses a Token-2022 extension Bollard does not support"
    },
    {
      "code": 6038,
      "name": "assetDisabled",
      "msg": "Collateral asset is disabled"
    },
    {
      "code": 6039,
      "name": "tooManyPositions",
      "msg": "Line already holds the maximum number of collateral assets"
    },
    {
      "code": 6040,
      "name": "valuationIncomplete",
      "msg": "Collateral valuation accounts are missing or do not match the line"
    },
    {
      "code": 6041,
      "name": "invalidPriceAccount",
      "msg": "Not a fully verified Pyth PriceUpdateV2 account"
    },
    {
      "code": 6042,
      "name": "wrongPriceFeed",
      "msg": "Price account is for a different Pyth feed"
    },
    {
      "code": 6043,
      "name": "stalePrice",
      "msg": "Pyth price is older than the pool's maximum price age"
    },
    {
      "code": 6044,
      "name": "priceConfidenceTooWide",
      "msg": "Pyth confidence interval is wider than the pool allows"
    },
    {
      "code": 6045,
      "name": "applicationNotPending",
      "msg": "Line application is not pending"
    },
    {
      "code": 6046,
      "name": "lineNotEmpty",
      "msg": "Line still has debt or collateral"
    },
    {
      "code": 6047,
      "name": "insufficientRecovery",
      "msg": "Amount exceeds collateral held for recovery"
    },
    {
      "code": 6048,
      "name": "proceedsBelowFloor",
      "msg": "Recovery proceeds are below the haircut value at the current price"
    },
    {
      "code": 6049,
      "name": "changeCancelled",
      "msg": "Change was cancelled"
    },
    {
      "code": 6050,
      "name": "wrongChangeTarget",
      "msg": "Change target does not match the change kind"
    },
    {
      "code": 6051,
      "name": "changeStale",
      "msg": "The target changed since this change was queued"
    },
    {
      "code": 6052,
      "name": "slippageExceeded",
      "msg": "Result is below the caller's minimum (slippage)"
    },
    {
      "code": 6053,
      "name": "invalidCredential",
      "msg": "Missing or invalid Solana Attestation Service credential"
    },
    {
      "code": 6054,
      "name": "credentialExpired",
      "msg": "Credential attestation has expired"
    },
    {
      "code": 6055,
      "name": "shareAccountFrozen",
      "msg": "Share token account is frozen: thaw it through Token ACL first"
    },
    {
      "code": 6056,
      "name": "parNotAllowed",
      "msg": "Par pricing for this mint needs an executed AllowPar change"
    },
    {
      "code": 6057,
      "name": "assetWeightBelowFloor",
      "msg": "Asset weight (100% - haircut) x max share would fall below the floor"
    },
    {
      "code": 6058,
      "name": "redeemCommitted",
      "msg": "Only Senior shares queued in the open epoch can be cancelled"
    }
  ],
  "types": [
    {
      "name": "applicationStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "pending"
          },
          {
            "name": "approved"
          },
          {
            "name": "rejected"
          }
        ]
      }
    },
    {
      "name": "attestationPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "equity",
            "type": "u64"
          },
          {
            "name": "reportHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "at",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "changeExecuted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "change",
            "type": "pubkey"
          },
          {
            "name": "target",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "changeKind"
              }
            }
          },
          {
            "name": "value",
            "type": "u64"
          },
          {
            "name": "executed",
            "docs": [
              "False when the change was cancelled instead."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "changeKind",
      "docs": [
        "Every loosening (and every covenant edit, asset listing and role change)",
        "waits on the pool's timelock. Kinds 0-6 target a Line, 7-10 a",
        "CollateralAsset, and 11-16 the Pool itself (the new key is the change's target)."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "raiseLimit"
          },
          {
            "name": "restoreFactor"
          },
          {
            "name": "setMinCollateral"
          },
          {
            "name": "setCallCollateral"
          },
          {
            "name": "setMinEquity"
          },
          {
            "name": "setMaturity"
          },
          {
            "name": "setRate"
          },
          {
            "name": "lowerHaircut"
          },
          {
            "name": "raiseMaxShare"
          },
          {
            "name": "enableAsset"
          },
          {
            "name": "allowPar"
          },
          {
            "name": "transferAuthority"
          },
          {
            "name": "setGuardian"
          },
          {
            "name": "setHarbormaster"
          },
          {
            "name": "setCredential"
          },
          {
            "name": "setLenderSchema"
          },
          {
            "name": "setProfessionalSchema"
          }
        ]
      }
    },
    {
      "name": "changeQueued",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "change",
            "type": "pubkey"
          },
          {
            "name": "target",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "changeKind"
              }
            }
          },
          {
            "name": "value",
            "type": "u64"
          },
          {
            "name": "eta",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "collateralAsset",
      "docs": [
        "Per-pool collateral registry entry, PDA `[\"collateral_asset\", pool, mint]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "tokenProgram",
            "docs": [
              "Token program that owns `mint` (classic SPL Token or Token-2022)."
            ],
            "type": "pubkey"
          },
          {
            "name": "feedId",
            "docs": [
              "Pyth price feed id. All zeros: priced at par (1 token = 1 stable token), no oracle."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "decimals",
            "type": "u8"
          },
          {
            "name": "haircutBps",
            "docs": [
              "Value counted = oracle value x (10_000 - haircut_bps) / 10_000."
            ],
            "type": "u16"
          },
          {
            "name": "maxShareBps",
            "docs": [
              "Cap on this asset's share of one line's collateral value."
            ],
            "type": "u16"
          },
          {
            "name": "enabled",
            "docs": [
              "Disabled assets cannot be posted (they keep their value)."
            ],
            "type": "bool"
          },
          {
            "name": "recoveryVault",
            "docs": [
              "Where seized collateral goes on default: the pool's cash vault for the",
              "stable mint itself, otherwise the PDA token account `[\"recovery\", pool, mint]`."
            ],
            "type": "pubkey"
          },
          {
            "name": "recoveryAmount",
            "docs": [
              "Seized tokens held in `recovery_vault`, not yet sold."
            ],
            "type": "u64"
          },
          {
            "name": "recoveryValue",
            "docs": [
              "Their mark (part of `pool.recovery_value`): `min(recovery_book, value now",
              "at recovery_haircut_bps)`, moved both ways by `mark_recovery` and `record_recovery`."
            ],
            "type": "u64"
          },
          {
            "name": "recoveryBook",
            "docs": [
              "Their book: the value booked at seizure, less the share of it released by sales."
            ],
            "type": "u64"
          },
          {
            "name": "recoveryHaircutBps",
            "docs": [
              "Haircut in force when the tokens now held were seized (the lowest one if",
              "several seizures are pooled). Marks and sale floors use it, not the",
              "asset's current haircut, so a later tightening cannot cheapen a sale."
            ],
            "type": "u16"
          },
          {
            "name": "parAllowed",
            "docs": [
              "Par pricing approved for a non-stable mint (`AllowPar`)."
            ],
            "type": "bool"
          },
          {
            "name": "version",
            "docs": [
              "Bumped whenever haircut, max share, enabled or par_allowed changes (by",
              "`tighten_asset` or `execute_change`). See `PendingChange.version`."
            ],
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "recoveryBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "collateralAssetSet",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "asset",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "feedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "haircutBps",
            "type": "u16"
          },
          {
            "name": "maxShareBps",
            "type": "u16"
          },
          {
            "name": "enabled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "collateralPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "position",
            "docs": [
              "Position after the change, in the asset's base units."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "collateralSeized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "booked",
            "docs": [
              "Value booked for the seized tokens (stable base units)."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "collateralWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "position",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "lender",
            "type": "pubkey"
          },
          {
            "name": "tranche",
            "type": "u8"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "unlockAt",
            "docs": [
              "Fender only: shares stay in escrow until this time (0 = minted to the lender)."
            ],
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "drawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "principal",
            "type": "u64"
          },
          {
            "name": "destination",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "epoch",
      "docs": [
        "Result of one processed redemption epoch, PDA `[\"epoch\", pool, id u32 LE]`.",
        "Created only for epochs that had shares queued."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u32"
          },
          {
            "name": "requestedShares",
            "docs": [
              "Senior shares queued when the epoch was processed (new requests plus rolled remainders)."
            ],
            "type": "u64"
          },
          {
            "name": "filledShares",
            "docs": [
              "Shares filled (burned) pro rata across every queued request."
            ],
            "type": "u64"
          },
          {
            "name": "payout",
            "docs": [
              "Stable set aside for the filled shares."
            ],
            "type": "u64"
          },
          {
            "name": "seniorValue",
            "docs": [
              "Senior value and supply at processing (the epoch NAV is value / supply)."
            ],
            "type": "u64"
          },
          {
            "name": "seniorSupply",
            "type": "u64"
          },
          {
            "name": "processedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "epochProcessed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "epoch",
            "type": "u32"
          },
          {
            "name": "requestedShares",
            "type": "u64"
          },
          {
            "name": "filledShares",
            "type": "u64"
          },
          {
            "name": "payout",
            "type": "u64"
          },
          {
            "name": "seniorValue",
            "type": "u64"
          },
          {
            "name": "seniorSupply",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "factorChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "from",
            "type": "u16"
          },
          {
            "name": "to",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "feesWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "feesOwed",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "fenderGated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "lists",
            "docs": [
              "Number of gate lists the Fender thaw now checks."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "fenderLock",
      "docs": [
        "A lender's Fender shares inside their lockup, PDA `[\"fender_lock\", pool, owner]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "lockedShares",
            "type": "u64"
          },
          {
            "name": "unlockAt",
            "docs": [
              "Every new Fender deposit resets this to `now + fender_lockup` for all locked shares."
            ],
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "fenderUnlocked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "freezeReason",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "none"
          },
          {
            "name": "staleData"
          },
          {
            "name": "harbormaster"
          },
          {
            "name": "council"
          }
        ]
      }
    },
    {
      "name": "initPoolParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "Risk Council: a keypair or a Squads v4 vault. It must hold SOL to pay rent."
            ],
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "type": "pubkey"
          },
          {
            "name": "harbormaster",
            "type": "pubkey"
          },
          {
            "name": "seniorTargetBps",
            "type": "u16"
          },
          {
            "name": "protocolFeeBps",
            "type": "u16"
          },
          {
            "name": "bufferBps",
            "type": "u16"
          },
          {
            "name": "minFenderBps",
            "type": "u16"
          },
          {
            "name": "maxAttestationAge",
            "type": "i64"
          },
          {
            "name": "loosenTimelock",
            "type": "i64"
          },
          {
            "name": "cureWindow",
            "type": "i64"
          },
          {
            "name": "maxPriceAge",
            "docs": [
              "Oldest Pyth price accepted, seconds (devnet 120)."
            ],
            "type": "i64"
          },
          {
            "name": "maxConfBps",
            "docs": [
              "Widest Pyth confidence accepted, as bps of the price."
            ],
            "type": "u16"
          },
          {
            "name": "epochLength",
            "docs": [
              "Senior redemption epoch length, seconds."
            ],
            "type": "i64"
          },
          {
            "name": "fenderLockup",
            "docs": [
              "Fender lockup after each deposit, seconds (0 = shares minted straight to the lender)."
            ],
            "type": "i64"
          },
          {
            "name": "windowPeriod",
            "docs": [
              "Fender redemption window period and length, seconds (period 0 = always open)."
            ],
            "type": "i64"
          },
          {
            "name": "windowLength",
            "type": "i64"
          },
          {
            "name": "credential",
            "docs": [
              "SAS credential and the schemas Senior and Fender depositors must hold",
              "(all zero = no credential gating)."
            ],
            "type": "pubkey"
          },
          {
            "name": "lenderSchema",
            "type": "pubkey"
          },
          {
            "name": "professionalSchema",
            "type": "pubkey"
          },
          {
            "name": "fenderGated",
            "docs": [
              "Fender as an allowlisted token: Token-2022 mint with DefaultAccountState =",
              "Frozen, gated through Token ACL (`gate_fender`). False = classic SPL Fender."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "line",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "borrower",
            "type": "pubkey"
          },
          {
            "name": "drawWallet",
            "docs": [
              "The only owner allowed to receive drawn stablecoins."
            ],
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u32"
          },
          {
            "name": "label",
            "docs": [
              "UTF-8 display name, zero padded."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "limit",
            "docs": [
              "SWL (safe working load)."
            ],
            "type": "u64"
          },
          {
            "name": "availFactorBps",
            "type": "u16"
          },
          {
            "name": "rateBps",
            "type": "u16"
          },
          {
            "name": "minCollateralBps",
            "type": "u16"
          },
          {
            "name": "callCollateralBps",
            "type": "u16"
          },
          {
            "name": "minEquity",
            "type": "u64"
          },
          {
            "name": "principal",
            "type": "u64"
          },
          {
            "name": "interestOwed",
            "type": "u64"
          },
          {
            "name": "lastAccrual",
            "type": "i64"
          },
          {
            "name": "positions",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "position"
                  }
                },
                4
              ]
            }
          },
          {
            "name": "collateralValue",
            "docs": [
              "Collateral value (haircut, concentration-capped) at the last valuation, in",
              "stable base units. Informational: every check recomputes it from the oracle."
            ],
            "type": "u64"
          },
          {
            "name": "valuedAt",
            "type": "i64"
          },
          {
            "name": "state",
            "type": {
              "defined": {
                "name": "lineState"
              }
            }
          },
          {
            "name": "frozenBy",
            "type": {
              "defined": {
                "name": "freezeReason"
              }
            }
          },
          {
            "name": "activatesAt",
            "type": "i64"
          },
          {
            "name": "maturity",
            "type": "i64"
          },
          {
            "name": "callDeadline",
            "type": "i64"
          },
          {
            "name": "delinquentSince",
            "type": "i64"
          },
          {
            "name": "lastAttestation",
            "type": "i64"
          },
          {
            "name": "lastEquity",
            "type": "u64"
          },
          {
            "name": "lastReportHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "bookedLoss",
            "type": "u64"
          },
          {
            "name": "application",
            "docs": [
              "Application this line was approved from (default when opened directly)."
            ],
            "type": "pubkey"
          },
          {
            "name": "version",
            "docs": [
              "Bumped whenever a governed line field (limit, factor, covenants, rate)",
              "changes, by `tighten` or `execute_change`. See `PendingChange.version`."
            ],
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "lineApplication",
      "docs": [
        "A borrower's on-chain line application, PDA `[\"application\", pool, id u32 LE]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "borrower",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u32"
          },
          {
            "name": "terms",
            "type": {
              "defined": {
                "name": "lineTerms"
              }
            }
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "applicationStatus"
              }
            }
          },
          {
            "name": "line",
            "docs": [
              "The line opened from this application (default until approved)."
            ],
            "type": "pubkey"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "decidedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "lineDecided",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "application",
            "type": "pubkey"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "line",
            "docs": [
              "The opened line (default on rejection)."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "lineDefaulted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "collateralSeized",
            "docs": [
              "Total value booked for seized collateral (cash plus recovery)."
            ],
            "type": "u64"
          },
          {
            "name": "principalWrittenOff",
            "type": "u64"
          },
          {
            "name": "interestWrittenOff",
            "type": "u64"
          },
          {
            "name": "bookedLossReleased",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "lineOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u32"
          },
          {
            "name": "borrower",
            "type": "pubkey"
          },
          {
            "name": "limit",
            "type": "u64"
          },
          {
            "name": "activatesAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "lineRequested",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "application",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u32"
          },
          {
            "name": "borrower",
            "type": "pubkey"
          },
          {
            "name": "limit",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "lineState",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "approved"
          },
          {
            "name": "active"
          },
          {
            "name": "frozen"
          },
          {
            "name": "called"
          },
          {
            "name": "delinquent"
          },
          {
            "name": "defaulted"
          },
          {
            "name": "closed"
          }
        ]
      }
    },
    {
      "name": "lineStateChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "from",
            "type": {
              "defined": {
                "name": "lineState"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "lineState"
              }
            }
          },
          {
            "name": "frozenBy",
            "type": {
              "defined": {
                "name": "freezeReason"
              }
            }
          },
          {
            "name": "at",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "lineTerms",
      "docs": [
        "Terms a borrower asks for (`request_line`) or the council opens directly (`open_line`)."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drawWallet",
            "type": "pubkey"
          },
          {
            "name": "label",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "limit",
            "type": "u64"
          },
          {
            "name": "rateBps",
            "type": "u16"
          },
          {
            "name": "minCollateralBps",
            "type": "u16"
          },
          {
            "name": "callCollateralBps",
            "type": "u16"
          },
          {
            "name": "minEquity",
            "type": "u64"
          },
          {
            "name": "maturity",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "lossRebooked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "bookedLoss",
            "type": "u64"
          },
          {
            "name": "poolExpectedLoss",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "pauseSet",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "deposits",
            "type": "bool"
          },
          {
            "name": "draws",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "pendingChange",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "target",
            "docs": [
              "The Line (kinds 0-6) or CollateralAsset (kinds 7-10) the change applies",
              "to, or the new key for the Pool kinds (11-16)."
            ],
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "changeKind"
              }
            }
          },
          {
            "name": "value",
            "type": "u64"
          },
          {
            "name": "from",
            "docs": [
              "The target field's value when queued (numeric kinds). `execute_change`",
              "fails with `ChangeStale` if it has moved since."
            ],
            "type": "u64"
          },
          {
            "name": "fromKey",
            "docs": [
              "The same for the Pool kinds: the key being replaced."
            ],
            "type": "pubkey"
          },
          {
            "name": "version",
            "docs": [
              "The target's `version` when queued (the Line, the CollateralAsset, or the",
              "Pool for kinds 11-16). Any later change to the target's governed fields",
              "bumps it, and `execute_change` then fails with `ChangeStale`, so a stale",
              "change never comes back even if the field returns to `from`."
            ],
            "type": "u32"
          },
          {
            "name": "proposer",
            "type": "pubkey"
          },
          {
            "name": "eta",
            "type": "i64"
          },
          {
            "name": "executed",
            "type": "bool"
          },
          {
            "name": "cancelled",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "pool",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "Risk Council."
            ],
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "docs": [
              "May pause deposits and draws, nothing else."
            ],
            "type": "pubkey"
          },
          {
            "name": "harbormaster",
            "docs": [
              "Keeper key: attest and tighten only."
            ],
            "type": "pubkey"
          },
          {
            "name": "stableMint",
            "docs": [
              "The pool's stablecoin (classic SPL Token or Token-2022)."
            ],
            "type": "pubkey"
          },
          {
            "name": "stableTokenProgram",
            "docs": [
              "Token program that owns `stable_mint`."
            ],
            "type": "pubkey"
          },
          {
            "name": "cashVault",
            "type": "pubkey"
          },
          {
            "name": "seniorMint",
            "type": "pubkey"
          },
          {
            "name": "fenderMint",
            "type": "pubkey"
          },
          {
            "name": "seniorEscrow",
            "docs": [
              "Senior shares waiting in the redemption queue."
            ],
            "type": "pubkey"
          },
          {
            "name": "fenderEscrow",
            "docs": [
              "Fender shares still inside their lockup."
            ],
            "type": "pubkey"
          },
          {
            "name": "fenderTokenProgram",
            "docs": [
              "Token program of the Fender mint: classic SPL Token, or Token-2022 for a",
              "gated pool (DefaultAccountState = Frozen, freeze authority held by Token ACL).",
              "Senior is always classic SPL Token."
            ],
            "type": "pubkey"
          },
          {
            "name": "credential",
            "docs": [
              "Solana Attestation Service credential (issuer) whose attestations gate",
              "deposits, and the schemas required for Senior (lender) and Fender",
              "(professional investor) deposits. A zero schema disables that check."
            ],
            "type": "pubkey"
          },
          {
            "name": "lenderSchema",
            "type": "pubkey"
          },
          {
            "name": "professionalSchema",
            "type": "pubkey"
          },
          {
            "name": "cash",
            "docs": [
              "Stable held in the cash vault as booked by the program. Every value and",
              "liquidity formula reads this, never the vault balance, so tokens sent to",
              "the vault directly (donations) change nothing."
            ],
            "type": "u64"
          },
          {
            "name": "seniorClaim",
            "docs": [
              "Senior's accrued claim in stable base units."
            ],
            "type": "u64"
          },
          {
            "name": "seniorLastAccrual",
            "type": "i64"
          },
          {
            "name": "totalPrincipalOut",
            "type": "u64"
          },
          {
            "name": "interestReceivable",
            "type": "u64"
          },
          {
            "name": "feesOwed",
            "docs": [
              "Protocol fees held inside the cash vault, excluded from pool value."
            ],
            "type": "u64"
          },
          {
            "name": "expectedLoss",
            "type": "u64"
          },
          {
            "name": "recoveryValue",
            "docs": [
              "Seized collateral held in recovery vaults: the sum of every asset's",
              "`recovery_value` mark."
            ],
            "type": "u64"
          },
          {
            "name": "pendingPayouts",
            "docs": [
              "Cash set aside in the cash vault for filled Senior redemptions not yet claimed."
            ],
            "type": "u64"
          },
          {
            "name": "queuedShares",
            "docs": [
              "Senior shares in `senior_escrow` waiting for an epoch fill."
            ],
            "type": "u64"
          },
          {
            "name": "cancellableShares",
            "docs": [
              "The part of `queued_shares` queued into the open epoch. Those shares can",
              "still be cancelled, so they do not count toward `SeniorQueueFirst`; at",
              "processing the unfilled rest rolls over and is committed."
            ],
            "type": "u64"
          },
          {
            "name": "seniorTargetBps",
            "type": "u16"
          },
          {
            "name": "protocolFeeBps",
            "type": "u16"
          },
          {
            "name": "bufferBps",
            "type": "u16"
          },
          {
            "name": "minFenderBps",
            "type": "u16"
          },
          {
            "name": "maxConfBps",
            "docs": [
              "Reject a Pyth price whose `conf / price` exceeds this."
            ],
            "type": "u16"
          },
          {
            "name": "stableDecimals",
            "type": "u8"
          },
          {
            "name": "maxAttestationAge",
            "type": "i64"
          },
          {
            "name": "loosenTimelock",
            "type": "i64"
          },
          {
            "name": "cureWindow",
            "type": "i64"
          },
          {
            "name": "maxPriceAge",
            "docs": [
              "Reject a Pyth price older than this many seconds."
            ],
            "type": "i64"
          },
          {
            "name": "epochLength",
            "docs": [
              "Senior redemption epoch length in seconds."
            ],
            "type": "i64"
          },
          {
            "name": "epochEndsAt",
            "docs": [
              "The open epoch ends (and can be processed) at this time."
            ],
            "type": "i64"
          },
          {
            "name": "epochId",
            "docs": [
              "Id of the open (not yet processed) epoch."
            ],
            "type": "u32"
          },
          {
            "name": "fenderLockup",
            "docs": [
              "Fender shares minted by a deposit stay locked this long."
            ],
            "type": "i64"
          },
          {
            "name": "windowAnchor",
            "docs": [
              "Fender redemption windows: open for `window_length` seconds of every",
              "`window_period`, counted from `window_anchor`. `window_period == 0` means always open."
            ],
            "type": "i64"
          },
          {
            "name": "windowPeriod",
            "type": "i64"
          },
          {
            "name": "windowLength",
            "type": "i64"
          },
          {
            "name": "lineCount",
            "type": "u32"
          },
          {
            "name": "changeCount",
            "type": "u32"
          },
          {
            "name": "applicationCount",
            "type": "u32"
          },
          {
            "name": "assetCount",
            "type": "u16"
          },
          {
            "name": "version",
            "docs": [
              "Bumped whenever a governed pool key (authority, guardian, Harbormaster,",
              "credential, schemas) changes. A queued Pool-kind change records it and",
              "fails with `ChangeStale` if it moved."
            ],
            "type": "u32"
          },
          {
            "name": "pausedDeposits",
            "type": "bool"
          },
          {
            "name": "pausedDraws",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "cashBump",
            "type": "u8"
          },
          {
            "name": "seniorBump",
            "type": "u8"
          },
          {
            "name": "fenderBump",
            "type": "u8"
          },
          {
            "name": "seniorEscrowBump",
            "type": "u8"
          },
          {
            "name": "fenderEscrowBump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "docs": [
              "Reserved for later versions (zero)."
            ],
            "type": {
              "array": [
                "u8",
                52
              ]
            }
          }
        ]
      }
    },
    {
      "name": "poolInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "stableMint",
            "type": "pubkey"
          },
          {
            "name": "stableTokenProgram",
            "type": "pubkey"
          },
          {
            "name": "fenderTokenProgram",
            "docs": [
              "SPL Token, or Token-2022 for a gated (allowlisted) Fender."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "position",
      "docs": [
        "One collateral asset held by a line. Slots are allocated by `post_collateral`",
        "in order and freed when `withdraw_collateral` empties them, so a line holds",
        "at most `MAX_POSITIONS` distinct assets at a time."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "docs": [
              "`Pubkey::default()` for an unused slot."
            ],
            "type": "pubkey"
          },
          {
            "name": "amount",
            "docs": [
              "Base units held in the vault `[\"collateral\", line, mint]`."
            ],
            "type": "u64"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "recoveryMarked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "asset",
            "type": "pubkey"
          },
          {
            "name": "recoveryValue",
            "docs": [
              "The asset's recovery mark after the change (up or down, never above its book)."
            ],
            "type": "u64"
          },
          {
            "name": "poolRecoveryValue",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "recoveryRecorded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "proceeds",
            "type": "u64"
          },
          {
            "name": "released",
            "docs": [
              "Booked recovery value released for the sold tokens."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "redeemClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "epoch",
            "docs": [
              "Epochs settled by this call, up to (not including) `epoch`."
            ],
            "type": "u32"
          },
          {
            "name": "filledShares",
            "type": "u64"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "redeemRequest",
      "docs": [
        "A lender's Senior redemption request, PDA `[\"redeem\", pool, owner]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "epoch",
            "docs": [
              "First epoch this request has not been settled against."
            ],
            "type": "u32"
          },
          {
            "name": "shares",
            "docs": [
              "Shares still queued."
            ],
            "type": "u64"
          },
          {
            "name": "cancellable",
            "docs": [
              "The part of `shares` queued into the open epoch `epoch`, which",
              "`cancel_redeem` may take back. Rolled-over shares are committed."
            ],
            "type": "u64"
          },
          {
            "name": "claimable",
            "docs": [
              "Settled payout not yet paid out."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "redeemRequested",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "epoch",
            "type": "u32"
          },
          {
            "name": "shares",
            "docs": [
              "Positive for a request, negative for a cancellation."
            ],
            "type": "i64"
          },
          {
            "name": "queued",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "redeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "lender",
            "type": "pubkey"
          },
          {
            "name": "tranche",
            "type": "u8"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "repaid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "line",
            "type": "pubkey"
          },
          {
            "name": "interestPaid",
            "type": "u64"
          },
          {
            "name": "principalPaid",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "roleRemoved",
      "docs": [
        "The council cleared the guardian (`role` 0) or the Harbormaster (1) at once."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "role",
            "type": "u8"
          },
          {
            "name": "removed",
            "docs": [
              "The key that held the role."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "shareMetadataSet",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "tranche",
            "type": "u8"
          },
          {
            "name": "created",
            "docs": [
              "True when the metadata account was created, false when it was updated."
            ],
            "type": "bool"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "applicationSeed",
      "docs": [
        "A borrower's line application: `[\"application\", pool, application_id u32 LE]`."
      ],
      "type": "bytes",
      "value": "[97, 112, 112, 108, 105, 99, 97, 116, 105, 111, 110]"
    },
    {
      "name": "cashSeed",
      "type": "bytes",
      "value": "[99, 97, 115, 104]"
    },
    {
      "name": "changeSeed",
      "type": "bytes",
      "value": "[99, 104, 97, 110, 103, 101]"
    },
    {
      "name": "collateralAssetSeed",
      "docs": [
        "Collateral registry entry: `[\"collateral_asset\", pool, mint]`."
      ],
      "type": "bytes",
      "value": "[99, 111, 108, 108, 97, 116, 101, 114, 97, 108, 95, 97, 115, 115, 101, 116]"
    },
    {
      "name": "collateralSeed",
      "docs": [
        "Line collateral vault: `[\"collateral\", line, mint]`, a token account owned by the pool."
      ],
      "type": "bytes",
      "value": "[99, 111, 108, 108, 97, 116, 101, 114, 97, 108]"
    },
    {
      "name": "epochSeed",
      "docs": [
        "A processed redemption epoch: `[\"epoch\", pool, epoch_id u32 LE]`."
      ],
      "type": "bytes",
      "value": "[101, 112, 111, 99, 104]"
    },
    {
      "name": "fenderEscrowSeed",
      "docs": [
        "Fender shares still inside their lockup: `[\"fender_escrow\", pool]`."
      ],
      "type": "bytes",
      "value": "[102, 101, 110, 100, 101, 114, 95, 101, 115, 99, 114, 111, 119]"
    },
    {
      "name": "fenderLockSeed",
      "docs": [
        "A lender's locked Fender shares: `[\"fender_lock\", pool, owner]`."
      ],
      "type": "bytes",
      "value": "[102, 101, 110, 100, 101, 114, 95, 108, 111, 99, 107]"
    },
    {
      "name": "fenderSeed",
      "type": "bytes",
      "value": "[102, 101, 110, 100, 101, 114]"
    },
    {
      "name": "lineSeed",
      "type": "bytes",
      "value": "[108, 105, 110, 101]"
    },
    {
      "name": "maxHaircutBps",
      "docs": [
        "Highest haircut any asset can carry (registration or tightening), so no",
        "asset can be marked to zero: seizure books and recovery floors stay positive."
      ],
      "type": "u16",
      "value": "9000"
    },
    {
      "name": "maxPositions",
      "docs": [
        "Distinct collateral assets one line can hold."
      ],
      "type": "u8",
      "value": "4"
    },
    {
      "name": "metadataSeed",
      "docs": [
        "Metadata PDA prefix: `[\"metadata\", TOKEN_METADATA_ID, mint]` under TOKEN_METADATA_ID."
      ],
      "type": "bytes",
      "value": "[109, 101, 116, 97, 100, 97, 116, 97]"
    },
    {
      "name": "minAssetWeightBps",
      "docs": [
        "Floor on an asset's weight, `(10_000 - haircut_bps) x max_share_bps / 10_000`,",
        "enforced at registration and by every `tighten_asset`. Each asset of a line",
        "counts for at least `market value x weight`, so no immediate tightening can",
        "value an asset below 10% of its market value (the same as the 90% haircut",
        "cap at a 100% max share), and none can value it at zero."
      ],
      "type": "u16",
      "value": "1000"
    },
    {
      "name": "minAvailFactorBps",
      "docs": [
        "Harbormaster may cut the available factor, but never below this floor."
      ],
      "type": "u16",
      "value": "2000"
    },
    {
      "name": "poolSeed",
      "type": "bytes",
      "value": "[112, 111, 111, 108]"
    },
    {
      "name": "recoverySeed",
      "docs": [
        "Pool recovery vault for seized collateral: `[\"recovery\", pool, mint]`."
      ],
      "type": "bytes",
      "value": "[114, 101, 99, 111, 118, 101, 114, 121]"
    },
    {
      "name": "redeemSeed",
      "docs": [
        "A lender's Senior redemption request: `[\"redeem\", pool, owner]`."
      ],
      "type": "bytes",
      "value": "[114, 101, 100, 101, 101, 109]"
    },
    {
      "name": "seniorEscrowSeed",
      "docs": [
        "Senior shares waiting in the redemption queue: `[\"senior_escrow\", pool]`."
      ],
      "type": "bytes",
      "value": "[115, 101, 110, 105, 111, 114, 95, 101, 115, 99, 114, 111, 119]"
    },
    {
      "name": "seniorSeed",
      "type": "bytes",
      "value": "[115, 101, 110, 105, 111, 114]"
    }
  ]
};
