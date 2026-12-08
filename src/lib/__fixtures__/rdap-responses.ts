/**
 * What registries answered to RDAP requests, kept as they came, for tests of
 * reading them. Only IANA's reserved example names, with the legal notices and
 * DNSSEC records left out for size. `BOOTSTRAP` is a few services of IANA's
 * list of who answers for which top-level domain, enough to try every way an
 * entry can look.
 */

export const BOOTSTRAP = {
  "description": "RDAP bootstrap file for Domain Name System registrations",
  "publication": "2026-12-02T20:00:03Z",
  "version": "1.0",
  "services": [
    [
      [
        "kg"
      ],
      [
        "http://rdap.cctld.kg/"
      ]
    ],
    [
      [
        "xn--kpry57d"
      ],
      [
        "https://ccrdap.twnic.tw/taiwan/"
      ]
    ],
    [
      [
        "uk"
      ],
      [
        "https://rdap.nominet.uk/uk/"
      ]
    ],
    [
      [
        "charity",
        "foundation",
        "gives",
        "giving",
        "ngo",
        "ong",
        "org",
        "xn--c1avg",
        "xn--i1b6b1a6a2e",
        "xn--nqv7f",
        "xn--nqv7fs00ema"
      ],
      [
        "https://rdap.publicinterestregistry.org/rdap/"
      ]
    ],
    [
      [
        "com"
      ],
      [
        "https://rdap.verisign.com/com/v1/"
      ]
    ],
    [
      [
        "net"
      ],
      [
        "https://rdap.verisign.com/net/v1/"
      ]
    ]
  ]
}

/** A registry that gives the registrar and says when it registered and when it expires. */
export const EXAMPLE_COM = {
  "objectClassName": "domain",
  "handle": "2336799_DOMAIN_COM-VRSN",
  "ldhName": "EXAMPLE.COM",
  "links": [
    {
      "value": "https://rdap.verisign.com/com/v1/domain/example.com",
      "rel": "self",
      "href": "https://rdap.verisign.com/com/v1/domain/example.com",
      "type": "application/rdap+json"
    }
  ],
  "status": [
    "client delete prohibited",
    "client transfer prohibited",
    "client update prohibited"
  ],
  "entities": [
    {
      "objectClassName": "entity",
      "handle": "376",
      "roles": [
        "registrar"
      ],
      "publicIds": [
        {
          "type": "IANA Registrar ID",
          "identifier": "376"
        }
      ],
      "vcardArray": [
        "vcard",
        [
          [
            "version",
            {},
            "text",
            "4.0"
          ],
          [
            "fn",
            {},
            "text",
            "RESERVED-Internet Assigned Numbers Authority"
          ]
        ]
      ]
    }
  ],
  "events": [
    {
      "eventAction": "registration",
      "eventDate": "1995-08-14T04:00:00Z"
    },
    {
      "eventAction": "expiration",
      "eventDate": "2027-08-13T04:00:00Z"
    },
    {
      "eventAction": "last changed",
      "eventDate": "2026-08-14T08:01:43Z"
    },
    {
      "eventAction": "last update of RDAP database",
      "eventDate": "2026-12-07T19:14:45Z"
    }
  ],
  "nameservers": [
    {
      "objectClassName": "nameserver",
      "ldhName": "ELLIOTT.NS.CLOUDFLARE.COM"
    },
    {
      "objectClassName": "nameserver",
      "ldhName": "HERA.NS.CLOUDFLARE.COM"
    }
  ],
  "rdapConformance": [
    "rdap_level_0",
    "icann_rdap_technical_implementation_guide_1",
    "icann_rdap_response_profile_1"
  ]
}

/** One that lists the events in another order, and names ICANN as the registrar. */
export const EXAMPLE_ORG = {
  "rdapConformance": [
    "rdap_level_0",
    "icann_rdap_response_profile_1",
    "icann_rdap_technical_implementation_guide_1",
    "redacted"
  ],
  "ldhName": "example.org",
  "unicodeName": "example.org",
  "nameservers": [
    {
      "ldhName": "katelyn.ns.cloudflare.com",
      "unicodeName": "katelyn.ns.cloudflare.com",
      "objectClassName": "nameserver",
      "handle": "015a30a32c164bb38d3a19605310ef74-LROR",
      "status": [
        "associated"
      ]
    },
    {
      "ldhName": "mitch.ns.cloudflare.com",
      "unicodeName": "mitch.ns.cloudflare.com",
      "objectClassName": "nameserver",
      "handle": "170d17d104f140d9931b0c34d69da8f6-LROR",
      "status": [
        "associated"
      ]
    }
  ],
  "objectClassName": "domain",
  "status": [
    "server delete prohibited",
    "server transfer prohibited",
    "server update prohibited"
  ],
  "events": [
    {
      "eventAction": "expiration",
      "eventDate": "2027-08-30T04:00:00Z"
    },
    {
      "eventAction": "registration",
      "eventDate": "1995-08-31T04:00:00Z"
    },
    {
      "eventAction": "last changed",
      "eventDate": "2026-10-14T04:00:57.481Z"
    },
    {
      "eventAction": "last update of RDAP database",
      "eventDate": "2026-12-07T19:15:12.797Z"
    }
  ],
  "entities": [
    {
      "vcardArray": [
        "vcard",
        [
          [
            "version",
            {},
            "text",
            "4.0"
          ],
          [
            "fn",
            {},
            "text",
            "ICANN"
          ]
        ]
      ],
      "roles": [
        "registrar"
      ],
      "publicIds": [
        {
          "type": "IANA Registrar ID",
          "identifier": "376"
        }
      ],
      "objectClassName": "entity",
      "handle": "376"
    }
  ],
  "links": [
    {
      "value": "https://rdap.publicinterestregistry.org/rdap/domain/example.org",
      "rel": "self",
      "href": "https://rdap.publicinterestregistry.org/rdap/domain/example.org",
      "type": "application/rdap+json"
    }
  ]
}

/** A registry that does not say when a domain expires. */
export const EXAMPLE_CO_UK = {
  "rdapConformance": [
    "redacted",
    "rdap_level_0"
  ],
  "objectClassName": "domain",
  "links": [
    {
      "value": "https://rdap.nominet.uk/uk/domain/example.co.uk",
      "rel": "self",
      "href": "https://rdap.nominet.uk/uk/domain/example.co.uk",
      "type": "application/rdap+json"
    }
  ],
  "events": [
    {
      "eventAction": "registration",
      "eventActor": "NETXPRESS",
      "eventDate": "1996-11-26T12:00:00Z"
    },
    {
      "eventAction": "last changed",
      "eventDate": "2019-06-20T14:09:35Z"
    },
    {
      "eventAction": "transfer",
      "eventDate": "2019-06-13T10:42:01Z"
    },
    {
      "eventAction": "last update of RDAP database",
      "eventDate": "2026-12-07T19:15:14.625Z"
    }
  ],
  "status": [
    "server delete prohibited",
    "server transfer prohibited",
    "server update prohibited"
  ],
  "handle": "D_21162736-UK",
  "ldhName": "example.co.uk",
  "unicodeName": "example.co.uk",
  "entities": [
    {
      "objectClassName": "entity",
      "handle": "NOMINET",
      "vcardArray": [
        "vcard",
        [
          [
            "version",
            {},
            "text",
            "4.0"
          ],
          [
            "fn",
            {},
            "text",
            "Nominet UK"
          ]
        ]
      ],
      "roles": [
        "registrar"
      ],
      "publicIds": [
        {
          "type": "Registry Identifier",
          "identifier": "NOMINET"
        }
      ]
    }
  ],
  "publicIds": [
    {
      "type": "Registry Identifier",
      "identifier": "D_21162736-UK"
    }
  ],
  "nameservers": [
    {
      "objectClassName": "nameserver",
      "links": [
        {
          "value": "https://rdap.nominet.uk/uk/nameserver/curt.ns.cloudflare.com.",
          "rel": "self",
          "href": "https://rdap.nominet.uk/uk/nameserver/curt.ns.cloudflare.com.",
          "type": "application/rdap+json"
        }
      ],
      "events": [
        {
          "eventAction": "registration",
          "eventActor": "ENOM",
          "eventDate": "2014-07-21T17:08:27Z"
        }
      ],
      "status": [
        "active",
        "associated"
      ],
      "handle": "H_594131-UK",
      "ldhName": "curt.ns.cloudflare.com.",
      "unicodeName": "curt.ns.cloudflare.com."
    },
    {
      "objectClassName": "nameserver",
      "links": [
        {
          "value": "https://rdap.nominet.uk/uk/nameserver/dee.ns.cloudflare.com.",
          "rel": "self",
          "href": "https://rdap.nominet.uk/uk/nameserver/dee.ns.cloudflare.com.",
          "type": "application/rdap+json"
        }
      ],
      "events": [
        {
          "eventAction": "registration",
          "eventActor": "LIVEDOMAINS",
          "eventDate": "2014-07-26T14:59:22Z"
        }
      ],
      "status": [
        "active",
        "associated"
      ],
      "handle": "H_616251-UK",
      "ldhName": "dee.ns.cloudflare.com.",
      "unicodeName": "dee.ns.cloudflare.com."
    }
  ]
}

/** A registry that says neither who the registrar is nor when the domain expires. */
export const EXAMPLE_DE = {
  "rdapConformance": [
    "rdap_level_0",
    "denic_version_0"
  ],
  "ldhName": "example.de",
  "status": [
    "active"
  ],
  "nameservers": [
    {
      "ldhName": "ns1078.ui-dns.biz.",
      "objectClassName": "nameserver"
    },
    {
      "ldhName": "ns1078.ui-dns.com.",
      "objectClassName": "nameserver"
    },
    {
      "ldhName": "ns1078.ui-dns.de.",
      "objectClassName": "nameserver"
    },
    {
      "ldhName": "ns1078.ui-dns.org.",
      "objectClassName": "nameserver"
    }
  ],
  "events": [
    {
      "eventAction": "last changed",
      "eventDate": "2018-08-10T05:24:12+02:00"
    }
  ],
  "entities": [],
  "objectClassName": "domain"
}
