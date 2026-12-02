import type {
  AmcProposal,
  GsbProposalValues,
  LedProposalValues,
  ProposalPage,
} from "@/lib/types/amc-proposal";

export const AMC_PROPOSAL_OFFICES = [
  "44, Satya Nagar, Bhubaneswar, Odisha 751007 India",
  "Plot No. 9, First Floor, Aditya Avenue, Airport Road, Bhopal, Madhya Pradesh 462030 India",
  "246/247, front of Podar World School, Near IT Park, New Jail Road, Badwai, Bhopal 462038",
] as const;

export const AMC_PROPOSAL_FACTORY_ADDRESS =
  "246/247, front of Podar World School, Near IT Park, New Jail Road, Badwai, Bhopal 462038";

export function defaultGsbProposalValues(): GsbProposalValues {
  return {
    issuerAddress: AMC_PROPOSAL_OFFICES[0],
    bankName: "CANARA BANK",
    officeAddress: "Circle Office, Bhubaneswar",
    date: "12-10-2026",
    earlierCircle: "Canara Bank Circle Office, Bhopal",
    earlierOrderDate: "17.01.2022",
    rates: [
      { id: "gsb-rate-1", srNo: "1", description: "Backlit Board – Cleaning Charges: Regular cleaning of the backlit board every month to maintain its cleanliness and appearance.", unit: "Sq. Ft.", rate: "15" },
      { id: "gsb-rate-2", srNo: "2", description: "Backlit Board – AMC: Quarterly maintenance and cleaning of the backlit board to maintain its proper condition and appearance.", unit: "Sq. Ft.", rate: "10" },
      { id: "gsb-rate-3", srNo: "3", description: "Fascia Change: Backlit 3M/LG/Avery media thermal print on HP latex machine", unit: "Sq. Ft.", rate: "280" },
      { id: "gsb-rate-4", srNo: "4", description: "LED Modules installed in GSB: Lighting Technologies - Ultra Glow 1.5w LED module high performance rain proof samsung brand LED driver (AC DC power supply fitting with ISI wiring fitting)", unit: "Sq. Ft.", rate: "180" },
      { id: "gsb-rate-5", srNo: "5", description: "Power Supply Installation / Replacement: Supply and installation / replacement of HiLight Brand Power Supply Unit, including proper wiring, electrical connections, and testing to ensure reliable operation of the LED display.", unit: "Per Piece", rate: "4,500" },
      { id: "gsb-rate-6", srNo: "6", description: "Framing Structure Replacement: Dismantling and removal of the existing framing structure and replacement with a new suitable support structure for the Glow Sign Board, including fabrication, installation, alignment and secure fixing at the site. Main frame for the box 1.0\" square MS pipe (22 gauge) with 2 coat enamel paint for protected from rust & corrosion", unit: "Sq. Ft.", rate: "175" },
      { id: "gsb-rate-7", srNo: "7", description: "Angles & Clamps for Support: Supply and installation of MS angles for support and reinforcement of the Glow Sign Board structure", unit: "Per Piece", rate: "2,500" },
      { id: "gsb-rate-8", srNo: "8", description: "Scaffolding Charges: Providing, installation and dismantling of scaffolding required for the installation, repair and maintenance of the Glow Sign Board at the site, including necessary labour and related handling charges.", unit: "Sq. Ft.", rate: "50" },
      { id: "gsb-rate-9", srNo: "9", description: "Timer: Supply and installation of L&T analog timer with proper wiring, connection, and testing.", unit: "Per Piece", rate: "5,500" },
    ],
  };
}

export function defaultLedProposalValues(): LedProposalValues {
  return {
    issuerAddress: AMC_PROPOSAL_OFFICES[1],
    refNo: "IA/2026/017",
    date: "27/Oct/2026",
    recipientDesignation: "The General Administration Section",
    bankName: "Bank of India",
    officeBranch: "Zonal Office, Bhopal",
    screenTitle: "P4 OUTDOOR DIGITAL LED SCREEN",
    subject: "AMC quotation for P4 Digital Signage Screen at Bank of India, New Market Branch.",
    originalRef: "REF/IA/1215",
    originalDate: "15/Sept/2026",
    schedule: [
      { id: "led-year-1", year: "Year 1", rate: "Complimentary", charge: "No charges" },
      { id: "led-year-2", year: "Year 2", rate: "15%", charge: "15%" },
      { id: "led-year-3", year: "Year 3", rate: "18%", charge: "18%" },
      { id: "led-year-4", year: "Year 4", rate: "21%", charge: "21%" },
      { id: "led-year-5", year: "Year 5", rate: "24%", charge: "24%" },
    ],
  };
}

export function buildAmcProposalPages(proposal: AmcProposal): ProposalPage[] {
  if (proposal.templateId === "gsb") {
    const { bankName, officeAddress, date, earlierCircle, earlierOrderDate, rates } = proposal.values;
    return [
      {
        blocks: [
          { type: "paragraph", text: "SIGNAGE | BRANDING | DIGITAL DISPLAY | ELECTRICAL WORKS" },
          { type: "title", text: "ANNUAL MAINTENANCE CONTRACT (AMC) PROPOSAL\nFOR CLEANING & MAINTENANCE OF GLOW SIGN BOARDS" },
          { type: "paragraph", text: `To,\n${bankName}\n${officeAddress}\nDate: ${date}` },
          { type: "section", text: "1. COVERING LETTER" },
          { type: "paragraph", text: `Dear Sir/Madam,\nIndian Art is pleased to submit this proposal for Cleaning and Annual Maintenance Contract (AMC) of Glow Sign Boards installed at ${bankName} branches/offices. Indian Art has previously undertaken the cleaning and AMC work for Glow Sign Boards under ${earlierCircle}. The earlier work order covered branches/offices under the then applicable regional jurisdiction and included monthly cleaning, breakdown support and maintenance services. This proposal is submitted for continuation/renewal of such services with revised commercial rates.` },
          { type: "section", text: "2. SCOPE OF SERVICES" },
          { type: "list", items: [
            "Monthly cleaning of Glow Sign Boards / Backlit Boards.",
            "Inspection of LED modules, LED strips, SMPS/power supply, wiring and electrical connections.",
            "Rectification of partial or complete illumination failures.",
            "Checking and rectification of loose connections and minor electrical faults.",
            "Checking of timer/automatic switching arrangements.",
            "Inspection of sign board face, frame, mounting and support system.",
            "Minor tightening, alignment and maintenance of the existing sign board.",
            "Breakdown visits in addition to scheduled cleaning visits.",
            "Submission of service/visit reports mentioning branch, issue, work carried out and material replaced.",
          ] },
          { type: "section", text: "3. PROPOSED RESPONSE & SERVICE SUPPORT" },
          { type: "table", headers: ["Service", "Proposed Response"], rows: [
            ["Complete Glow Sign Board failure", "Within 24 hours"],
            ["Partial illumination / LED failure", "Within 24-48 hours"],
            ["Minor rectification", "Within 48 hours"],
            ["Major repair / fabrication", "Site inspection and quotation after approval"],
          ] },
        ],
      },
      {
        blocks: [
          { type: "section", text: "4. COMMERCIAL RATE CHART - PROPOSED AMC RATES" },
          { type: "paragraph", text: "The following are the proposed revised rates for the AMC period. GST shall be extra as applicable. Scheduled cleaning shall be carried out on a monthly basis." },
          { type: "table", headers: ["Sr. No.", "Description", "Unit", "Proposed Rate (₹)"], rows: rates.map((rate) => [rate.srNo, rate.description, rate.unit, rate.rate]) },
          { type: "paragraph", text: `Rate basis: The above chart has been prepared with reference to the earlier ${bankName} work order dated ${earlierOrderDate} issued to Indian Art, while revising the commercial rates for the proposed new AMC period.` },
        ],
      },
      {
        blocks: [
          { type: "section", text: "5. AMC & CLEANING TERMS" },
          { type: "list", items: [
            "Scheduled cleaning shall be carried out on a monthly basis.",
            "Breakdown calls shall be attended in addition to scheduled cleaning visits.",
            "AMC and cleaning rates include labour, normal scaffolding and accessories required for routine service, subject to the scope agreed in the final work order.",
            "No harmful chemicals shall be used for cleaning the sign boards.",
            "Services shall be available on call on working days; emergency/holiday support shall be coordinated as required.",
            "Any major repair, complete fascia replacement, major structural work, crane/hydraulic equipment or new fabrication shall be treated as additional work and executed only after approval.",
            `Bills shall be submitted along with service/visit reports and supporting documents as required by ${bankName}.`,
            "Payment shall be made as per the payment cycle and conditions finalized in the purchase/work order.",
          ] },
          { type: "section", text: "6. EXCLUSIONS / ADDITIONAL WORK" },
          { type: "list", items: [
            "Complete replacement of sign board or major fabrication.",
            "Major civil/electrical infrastructure work.",
            "Crane/hydraulic equipment charges where specifically required.",
            "Damage caused by accident, vandalism, fire, natural calamity or third-party activity.",
            "Relocation or major modification of existing sign boards.",
            "Replacement of complete acrylic/flex face unless specifically included in the approved work order.",
          ] },
          { type: "section", text: "7. REPORTING" },
          { type: "paragraph", text: "For each scheduled or breakdown visit, Indian Art can provide a service report containing branch name, location, date of visit, complaint/fault, work performed, material replaced and current status of the sign board. Photographs can be provided where required." },
          { type: "section", text: "8. CONTRACT PERIOD" },
          { type: "paragraph", text: `The proposed AMC shall remain valid for 12 months from the date of commencement / Work Order, unless otherwise specified by ${bankName}.` },
          { type: "paragraph", text: "Mission: Do The Impossible" },
          { type: "section", text: "9. PAYMENT TERMS" },
          { type: "list", ordered: true, items: [
            "Cleaning Charges shall be billed separately on a monthly basis, based on the actual area of Glow Sign Boards cleaned during the respective month.",
            "AMC Charges shall be billed separately on a quarterly basis, as per the approved AMC rate and applicable covered area.",
            `Any repair, replacement or additional work required at a branch shall be billed separately as per the approved Rate Chart given in this proposal, after obtaining the required approval from ${bankName}.`,
            "GST shall be charged extra as applicable.",
            `Bills shall be submitted along with applicable service/visit reports and supporting documents as required by ${bankName}.`,
          ] },
        ],
      },
      {
        blocks: [
          { type: "section", text: "10. VALIDITY OF COMMERCIAL OFFER" },
          { type: "paragraph", text: "This commercial proposal shall remain valid for 30 days from the date of submission, unless extended by mutual consent." },
          { type: "section", text: "11. INDIAN ART - SERVICE COMMITMENT" },
          { type: "paragraph", text: `Indian Art shall provide responsive field support, preventive maintenance, proper reporting and professional handling of ${bankName} signage with the objective of maintaining proper illumination, appearance and uptime.` },
          { type: "section", text: "12. ACCEPTANCE" },
          { type: "paragraph", text: `We look forward to continuing our association with ${bankName} and providing reliable Glow Sign Board cleaning and maintenance services.` },
          { type: "signature", lines: ["For INDIAN ART", "Stamp & Signature", "Vision: See The Invisible | Mission: Do The Impossible"] },
        ],
      },
    ];
  }

  const values = proposal.values;
  return [
    {
      blocks: [
        { type: "paragraph", text: `REF: ${values.refNo}    |    Date: ${values.date}` },
        { type: "paragraph", text: `To,\n${values.recipientDesignation}\n${values.bankName}\n${values.officeBranch}` },
        { type: "title", text: `QUOTATION FOR ANNUAL MAINTENANCE CONTRACT (AMC)\n${values.screenTitle}` },
        { type: "paragraph", text: `Subject: ${values.subject}` },
        { type: "paragraph", text: `With reference to the original quotation Ref. ${values.originalRef} dated ${values.originalDate}, the Annual Maintenance Contract (AMC) charges shall be applicable from the second year onwards as per the agreed year-wise percentage rates. The first year shall be provided free of charge. AMC charges shall be billed separately as per the applicable terms and conditions.` },
        { type: "section", text: "AMC CHARGES - YEAR-WISE SCHEDULE" },
        { type: "table", headers: ["Year", "AMC Rate", "Charges"], rows: values.schedule.map((row) => [row.year, row.rate, row.charge]) },
        { type: "section", text: "TERMS & CONDITIONS" },
        { type: "list", ordered: true, items: [
          "Year 1 shall be complimentary, with no AMC charges.",
          "AMC charges shall commence from Year 2 at the rates listed above.",
          "Applicable GST on AMC invoices, if chargeable, shall be added separately as per prevailing tax regulations.",
          "Coverage, service visits, exclusions and payment schedule shall be governed by the mutually approved AMC work order.",
        ] },
      ],
    },
    {
      blocks: [
        { type: "paragraph", text: "Our offering in the area of LED video walls is unique for several reasons:" },
        { type: "list", items: [
          "We are a full spectrum production company which means we can provide a turnkey solution that incorporates rigging, audio, media servers, data management, custom fabrication, carpentry and lighting if needed",
          "Our turnkey approach ensures greater service delivery, lower costs, less management and integrated technical solutions",
          "Our rigging department can design bespoke rigging solutions to meet specific needs for each project; thus allowing us to setup in small and unusual spaces",
          "Full time product specialists know the product to a high in-depth level",
          "We typically set up the entire screen in the exact arrangement it is to be used prior to dispatch to speed up setup onsite",
          "A full stock of spare parts is carried to each event; which allows for instant repair of any faults onsite",
        ] },
        { type: "section", text: "Our Objective" },
        { type: "paragraph", text: "We aim to provide a unique and memorable experience to our customers. Each customer is different and so each project is unique. Our LED screens are exemplary for the innovation that goes into their engineering. From designs to display, from brightness to picture quality, from technology to aesthetics, from performance to live, our ambition is to customize the product for each and every customer." },
        { type: "section", text: "Reliable Services" },
        { type: "paragraph", text: "Here, at Indian Art, we cover everything from sales to after sale technical support services. We have a service and repair centre where we look forward to address the issues of our customers, resolve those issues and serve our customers at best. We understand the needs of our valuable customers and so our team is available 24x7 through email and online chat." },
        { type: "section", text: "Inspired Design" },
        { type: "paragraph", text: "We introduce best advance technology & High quality Led products all the time. Our products are seamless, Ultra design & Light weighted, excellent colour uniformity and experience true HD quality video with interactive format and sharper picture. Whether you are a Stage designer, Project Manager, Advertising company owner, or a trusted partner of media & entertainment, Indian Art is dedicated to provide the best to our clients." },
        { type: "signature", lines: ["INDIAN ART BHOPAL", "Stamp & Signature"] },
      ],
    },
  ];
}
