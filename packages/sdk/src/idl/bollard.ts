/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/bollard.json`.
 */
export type Bollard = {
  "address": "CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi",
  "metadata": {
    "name": "bollard",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Bollard: part-secured USDC credit lines funded by Senior and Fender tranches"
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
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "line",
          "writable": true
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
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "shareMint",
          "writable": true
        },
        {
          "name": "lenderUsdc",
          "writable": true
        },
        {
          "name": "lenderShares",
          "docs": [
            "(ATA program `CreateIdempotent`, which verifies the address, owner and mint)."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
            "handler); the token program rejects a mint mismatch with the cash vault."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
            "line",
            "change"
          ]
        },
        {
          "name": "line",
          "writable": true,
          "relations": [
            "change"
          ]
        },
        {
          "name": "change",
          "writable": true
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
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "usdcMint"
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
                "path": "usdcMint"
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
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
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
          "name": "usdcMint"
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
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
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
          "name": "params",
          "type": {
            "defined": {
              "name": "openLineParams"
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
              }
            ]
          }
        },
        {
          "name": "source",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
          "writable": true,
          "relations": [
            "line"
          ]
        },
        {
          "name": "line"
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
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "seniorMint",
          "writable": true
        },
        {
          "name": "fenderMint",
          "writable": true
        },
        {
          "name": "lenderShares",
          "docs": [
            "only with the lender's signature and rejects a mint mismatch."
          ],
          "writable": true
        },
        {
          "name": "lenderUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
            "line"
          ]
        },
        {
          "name": "cashVault"
        },
        {
          "name": "line",
          "writable": true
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
              }
            ]
          }
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
          "name": "cashVault",
          "writable": true
        },
        {
          "name": "destination",
          "docs": [
            "the token program rejects a mint mismatch with the cash vault."
          ],
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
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
      "msg": "Not a token account of the pool's USDC mint"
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
      "msg": "Draw check 5: collateral below the minimum collateral ratio"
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
      "msg": "Destination must be a USDC account owned by the line's draw wallet"
    },
    {
      "code": 6022,
      "name": "timelockNotElapsed",
      "msg": "Timelock has not elapsed"
    },
    {
      "code": 6023,
      "name": "cannotLoosen",
      "msg": "Harbormaster actions can only tighten a line"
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
    }
  ],
  "types": [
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
            "name": "line",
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
          }
        ]
      }
    },
    {
      "name": "changeKind",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "raiseLimit"
          },
          {
            "name": "restoreFactor"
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
            "name": "line",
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
      "name": "collateralPosted",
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
            "name": "collateral",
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
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "collateral",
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
              "The only owner allowed to receive drawn USDC."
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
            "name": "collateral",
            "type": "u64"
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
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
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
      "name": "openLineParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "borrower",
            "type": "pubkey"
          },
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
            "name": "line",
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
            "name": "usdcMint",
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
            "name": "seniorClaim",
            "docs": [
              "Senior's accrued claim in USDC base units."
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
            "name": "lineCount",
            "type": "u32"
          },
          {
            "name": "changeCount",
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
            "name": "usdcMint",
            "type": "pubkey"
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
      "name": "collateralSeed",
      "type": "bytes",
      "value": "[99, 111, 108, 108, 97, 116, 101, 114, 97, 108]"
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
      "name": "metadataSeed",
      "docs": [
        "Metadata PDA prefix: `[\"metadata\", TOKEN_METADATA_ID, mint]` under TOKEN_METADATA_ID."
      ],
      "type": "bytes",
      "value": "[109, 101, 116, 97, 100, 97, 116, 97]"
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
      "name": "seniorSeed",
      "type": "bytes",
      "value": "[115, 101, 110, 105, 111, 114]"
    }
  ]
};
