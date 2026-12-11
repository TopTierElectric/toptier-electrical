// Fixtures for scripts/test-contact-function.mjs.
//
// GENUINE: realistic messages a West Michigan electrician's customers send,
// written to probe the spam screen for false positives (people who mention
// their own profession, paste product links or email signatures, apologise
// for a small job, and so on). Every name and address is invented.
// Rows are [category, name, message].
export const GENUINE = [
  // ---------- A. homeowners ----------
  [
    'homeowner',
    'Karen Vander Ploeg',
    'Our breaker for the kitchen keeps tripping whenever the microwave and toaster run at the same time. House is in Zeeland, built 1978. Can someone come take a look next week?',
  ],
  [
    'homeowner',
    'Mike DeYoung',
    'Looking for a quote to upgrade from 100 amp to 200 amp service. We are adding a hot tub and eventually an EV charger. Home is in Hudsonville.',
  ],
  [
    'homeowner',
    "Shannon O'Brien",
    'Half the outlets in my living room stopped working last night. No breakers are tripped that I can see. I have a newborn at home so sooner is better. Thanks!',
  ],
  [
    'homeowner',
    'Tom Hoekstra',
    'I have a Federal Pacific panel and my insurance company says it has to be replaced before they will renew. What would that cost and how soon could you do it?',
  ],
  [
    'homeowner',
    'Jessica Nguyen',
    'We just bought a house in Holland and the inspection report flagged double tapped breakers, an ungrounded outlet in the bathroom and no GFCI protection in the kitchen. Could you give us an estimate to correct everything on the report?',
  ],
  [
    'homeowner',
    'Dave Bosch',
    'Need a generator hookup. I have a Generac 22kw on order from Lowes and need someone to do the transfer switch and gas line coordination. Allegan county.',
  ],
  [
    'homeowner',
    'Rachel Kim',
    'Lights flicker in the whole house when the AC kicks on. It has gotten worse this summer. Is that something you troubleshoot?',
  ],
  [
    'homeowner',
    'Brian Zylstra',
    'Want 6 recessed lights added in the family room plus a dimmer. Attic access is good. Ballpark price?',
  ],
  [
    'homeowner',
    'Linda Meyers',
    'I smell something burning near an outlet in my bedroom and the cover plate is warm. I turned the breaker off. Please call me as soon as you can.',
  ],
  [
    'homeowner',
    'Carlos Ramirez',
    'We are finishing our basement and need the electrical roughed in. About 900 sq ft, one bedroom, a bathroom and a wet bar. Permit is already pulled by me as the homeowner but I would rather have a licensed electrician do the work.',
  ],
  [
    'homeowner',
    'Amy Postma',
    'My husband passed away last year and he always handled this stuff. The outdoor outlets on the deck do not work and the garage door opener outlet sparks. I am on a fixed income so I need to know the cost before any work starts.',
  ],
  [
    'homeowner',
    'Greg Timmer',
    'Pole barn needs power. 40x60, about 150 feet from the house. Want a 100 amp subpanel, lights, and a 50 amp welder outlet. Would you trench or do we need to hire that separately?',
  ],
  [
    'homeowner',
    'Stephanie Wolters',
    'Looking to add a ceiling fan in two bedrooms where there is currently no light fixture at all, just switched outlets.',
  ],
  [
    'homeowner',
    'Paul Jansen',
    'Knob and tube wiring in the upstairs of a 1920s farmhouse in Hamilton. Insurance wants it gone. Looking for a rewire estimate and a rough timeline.',
  ],
  [
    'homeowner',
    'Megan Schut',
    'Our smoke detectors keep chirping and going off at 3am even with new batteries. They are hardwired and about 15 years old. Can you replace all 7?',
  ],
  [
    'homeowner',
    'Ron Kuiper',
    'Need a 240v outlet in the garage for a table saw and a dust collector. Panel is in the garage already so it should be an easy run.',
  ],
  [
    'homeowner',
    'Heather Lubbers',
    'Whole house surge protector - do you install those? We lost a fridge and a TV in the storm last month.',
  ],
  [
    'homeowner',
    'Jim Overbeek',
    'The power company said the problem is on my side of the meter. The mast pulled away from the house when a tree limb came down. Need this fixed ASAP, they will not reconnect until it is repaired and inspected.',
  ],
  [
    'homeowner',
    'Nicole Brower',
    'Bathroom remodel. Need to move a switch, add a GFCI outlet, add an exhaust fan with a timer, and two sconces. Tile guy starts in 3 weeks so I need the rough in done before that.',
  ],
  [
    'homeowner',
    'Scott Vande Bunte',
    'Hot tub delivery is June 12. Need a 50 amp GFCI disconnect installed before then. Tub will sit about 30 ft from the panel on the back of the house.',
  ],
  [
    'homeowner',
    'Emily Tran',
    'Electric bill doubled over the past two months with no change in how we live. Is there a way to figure out what is drawing so much? Do you do energy audits?',
  ],
  [
    'homeowner',
    'Bob Sikkema',
    'Aluminum wiring in a 1972 ranch in Wyoming MI. Buyer inspection brought it up. What are my options and what do they run?',
  ],
  [
    'homeowner',
    'Tina Vredeveld',
    'Need landscape lighting repaired. Transformer hums but no lights come on. Also want two more path lights added by the driveway.',
  ],
  [
    'homeowner',
    'Andrew Dykstra',
    'I am adding a mini split heat pump in the sunroom. HVAC company says I need a dedicated 20 amp 240v circuit and a disconnect outside. Can you do just that part?',
  ],
  [
    'homeowner',
    'Marcia Elenbaas',
    'Doorbell transformer died I think. Also would like to know what it would cost to add an outlet behind the wall mounted TV so the cords are hidden.',
  ],
  [
    'homeowner',
    'Kevin Stegeman',
    'Got shocked touching the kitchen faucet and the dishwasher at the same time. Not a big shock but definitely felt it. Stopped using the dishwasher. How fast can you get out here? Saugatuck.',
  ],
  [
    'homeowner',
    'Deb Rozema',
    'Estimate for replacing old two prong outlets with grounded ones throughout the house. Roughly 30 outlets. 1955 home in Grand Haven.',
  ],
  [
    'homeowner',
    'Josh Bultema',
    'Sump pump keeps tripping the GFCI in the basement. Plumber says it is electrical, not the pump. Would like a dedicated circuit for it.',
  ],
  [
    'homeowner',
    'Pat Machiela',
    'Do you service Fennville? Need a panel swap. Zinsco panel, 100 amp, 20 spaces, completely full.',
  ],
  [
    'homeowner',
    'Laura VanderMolen',
    'We are selling our house and the buyer wants the open junction boxes in the attic and the missing knockouts in the panel fixed before closing on the 28th. Is that doable?',
  ],

  // ---------- B. landlords / property managers ----------
  [
    'landlord',
    'Steve Hartgerink',
    'I own a 4 unit rental in Holland. The city rental inspection failed on missing GFCIs and a few open grounds. Need those fixed and a letter stating it was done by a licensed electrician. Reinspection is in 30 days.',
  ],
  [
    'landlord',
    'Diane Kamps',
    'Tenant reports the stove outlet melted. I need it replaced and the circuit checked today or tomorrow if at all possible. Property is on 16th street.',
  ],
  [
    'landlord',
    'Marcus Johnson',
    'I bought a duplex in Muskegon for passive income and I want to split the electric so each unit has its own meter and panel. Right now it is all on one 100 amp service. What does something like that cost?',
  ],
  [
    'property manager',
    'Brenda Schrotenboer',
    'I manage about 60 doors for three owners in the Grand Rapids area. Looking for a reliable electrician for turnovers and tenant service calls. Would you be interested in that kind of ongoing work? What are your hourly rates and trip charge?',
  ],
  [
    'property manager',
    'Jason Wierenga',
    'Property manager for Lakeshore Rentals. We have a tenant complaint about flickering lights in unit 3B and a dead outlet in the laundry room. Please send your W9 and certificate of insurance along with availability.',
  ],
  [
    'landlord',
    'Phil Kooiker',
    'Converting a single family into a two unit. The city requires separate services. Can you give me a price to add a second meter and a 100 amp panel for the upstairs?',
  ],
  [
    'landlord',
    'Angela Rivera',
    'Section 8 inspection is next Friday. Inspector list from last time: cover plates missing, bathroom fan not working, outlet by kitchen sink not GFCI. Three units total. Can you get to it before then?',
  ],
  [
    'property manager',
    'Todd Berghorst',
    'HOA board for Macatawa Woods condos. Our parking lot pole lights are out, 4 of 9. I am the decision maker on this one so no need to wait for a board vote. Looking for a quote to repair or convert to LED.',
  ],
  [
    'landlord',
    'Rick Nyenhuis',
    'Tenant moved out and left a mess. Several outlets are painted over, two have burn marks, and somebody added a homemade extension to the garage with lamp cord. Need it made safe before I rent it again.',
  ],
  [
    'property manager',
    'Courtney Blauwkamp',
    'We manage a 24 unit apartment building in Kentwood. Fire marshal wrote us up for emergency lights and exit signs that do not work on battery. Need testing and replacement of about 30 fixtures plus documentation for the marshal.',
  ],
  [
    'landlord',
    'Gary Vugteveen',
    'Student rental near Hope College. Need smoke and CO detectors interconnected per the new city ordinance. 5 bedrooms.',
  ],
  [
    'landlord',
    'Yolanda Garcia',
    'My tenant says she gets a tingle from the shower handle. I am out of state and need somebody I can trust to go check it. I can pay by credit card over the phone. Please reply to this email or call me, either works.',
  ],
  [
    'property manager',
    'Derek Mulder',
    'Commercial strip mall in Jenison, 6 tenants. Common area lighting timer is failing and the monument sign is dark. Would like someone to look at both and price out a photocell and LED retrofit.',
  ],
  [
    'landlord',
    'Sue Tubergen',
    'Airbnb cottage in Saugatuck. Guests keep tripping the breaker running the space heater and hair dryer. Would like a couple of dedicated circuits added before the summer season. I have booked appointments with two other electricians too, just being upfront.',
  ],
  [
    'landlord',
    'Hank Brouwer',
    'Old farmhouse rental has fuses not breakers. 60 amp service. Tenant keeps putting in 30 amp fuses. I want a new 100 or 200 amp breaker panel before something burns.',
  ],

  // ---------- C. realtors ----------
  [
    'realtor',
    'Kristin Bos',
    'I am a realtor with Five Star in Holland. My buyers close in two weeks and the inspector called out a recalled Challenger panel. Seller agreed to replace it. Can you quote it this week and do the work before closing?',
  ],
  [
    'realtor',
    'Matt VanDyke',
    'Listing agent here. Inspection found reversed polarity on 6 outlets and no GFCI in garage or exterior. Need a quick turnaround quote and an invoice the seller can show the buyer.',
  ],
  [
    'realtor',
    'Jennifer Lopez-Haan',
    'I have a client buying a 1960s home in Zeeland with a 60 amp fuse box. Lender will not close without at least 100 amp breakers. Can you provide a written estimate I can send to the lender?',
  ],
  [
    'realtor',
    'Chad Boersma',
    'Realtor, Coldwell Banker. I send a lot of buyers looking for a trustworthy electrician after inspections. Do you have a card or flyer I can hand out? Also need a price on swapping a Zinsco panel on Lakewood Blvd.',
  ],
  [
    'realtor',
    'Melissa Tanis',
    'Seller needs an electrical safety letter for an FHA appraisal. Appraiser noted exposed wiring in the basement. Can you fix and write the letter?',
  ],
  [
    'realtor',
    'Doug Essenburg',
    'We are staging a house and three of the can lights in the kitchen do not work, plus the front porch light. Vacant home, lockbox on the door. Can you fit it in before photos on Thursday?',
  ],
  [
    'realtor',
    'Priya Patel',
    'My buyers want to know what it would cost to add an EV charger and a hot tub circuit to the house on 32nd before they write an offer. Panel photo attached to my text earlier. Rough numbers are fine.',
  ],
  [
    'realtor',
    'Ben Lamer',
    'Pre-listing inspection turned up aluminum branch wiring. Seller wants to do the COPALUM or AlumiConn fix instead of a rewire. Do you do that and what does it run per outlet?',
  ],

  // ---------- D. general contractors ----------
  [
    'gc',
    'Travis Huizenga',
    'GC here, Huizenga Builders. Kitchen remodel in East Grand Rapids. Need an electrician to relocate range circuit, add island outlets, undercabinet lighting and 8 cans. Demo is done, ready for rough in next week. Plans available.',
  ],
  [
    'gc',
    'Luke Vander Kolk',
    'We need to schedule a demo of the old knob and tube before the insulators come in on the 14th, then a full rewire. 1,800 sq ft two story in Heritage Hill. Can you walk it with me this week?',
  ],
  [
    'gc',
    'Sam Petroelje',
    'Looking for an electrical sub for a 3,200 sq ft new build in Hamilton. Plans attached to email I will send. Need bid by Friday. Service is 400 amp with a generator ready panel.',
  ],
  [
    'gc',
    'Eric Yonker',
    'Bathroom addition, need rough and finish electrical. Heated floor, exhaust fan, vanity lights, 2 GFCIs. Would you be interested in bidding it? Framing is done on Tuesday.',
  ],
  [
    'gc',
    'Nate Diepenhorst',
    'I run a small remodeling company and my usual electrician retired. Looking for someone to work with regularly, mostly kitchens, baths and basements in the Holland Zeeland area. We specialize in older homes so there are usually surprises in the walls.',
  ],
  [
    'gc',
    'Alex Boeve',
    'Tenant buildout for a dental office in Hudsonville, 2,400 sq ft. Need pricing for power and lighting per the attached drawings (will email). Includes dedicated circuits for 5 operatories, compressor and vacuum in the mechanical room, x-ray, and a sterilization center.',
  ],
  [
    'gc',
    'Dan Hulst',
    'Deck and three season room. Need 4 outlets, a fan, two exterior sconces and a switch leg for future heaters. Inspector for Laketown Township wants a licensed electrician on the permit.',
  ],
  [
    'gc',
    'Kyle Raterink',
    'Fire restoration job in Wyoming. Kitchen and one bedroom were gutted. Insurance is paying. Need electrical scope priced using Xactimate line items if possible, otherwise your normal quote is fine.',
  ],
  [
    'gc',
    'Mitch Aukeman',
    'Garage addition with a bonus room above. Need a subpanel, 6 outlets, lights, a mini split circuit and a 14-50 for an RV. Can you send a proposal? I can send you a proposal request form if you need it for your records.',
  ],
  [
    'gc',
    'Jordan Slenk',
    'Solar installer here. We need a main panel upgrade done ahead of a 10kw install in Zeeland. Homeowner has a 100 amp Murray panel that is full. We sub this out. Do you take that kind of work and what is your lead time?',
  ],
  [
    'gc',
    'Tyler Grasman',
    'Plumber, not a GC. Customer of mine needs a dedicated 240v 30a circuit for a tankless electric water heater x3 breakers actually (it needs three 40 amp double poles). I told them their 100 amp panel will not handle it. Can you talk to them about a service upgrade?',
  ],
  [
    'gc',
    'Cody Zuverink',
    'Pool builder. We need bonding and a subpanel for a 16x32 inground pool in Byron Center, plus a heater circuit and an automatic cover circuit. Inspection needs to pass before we pour the deck on the 20th.',
  ],

  // ---------- E. restaurant / shop owners ----------
  [
    'restaurant',
    'Maria Hernandez',
    'I own a taqueria on Washington Ave. Our walk in cooler keeps tripping the breaker overnight and we are losing product. Need someone today if possible.',
  ],
  [
    'restaurant',
    'Tony Russo',
    'Opening a pizza place in the old bank building downtown Allegan. Need a 3 phase oven hooked up, hood controls, and about 20 new outlets. Health department inspection is in 5 weeks.',
  ],
  [
    'shop',
    'Beth Vanden Berg',
    'I have a small boutique on 8th Street in Holland. The track lighting is ancient and half the heads do not work. Would like LED track or something nicer. We are open 10 to 6 so the work would have to be before or after hours.',
  ],
  [
    'restaurant',
    'Ahmed Hassan',
    'Coffee shop buildout in Grandville. Need circuits for two espresso machines (220v), grinders, a display fridge, a dishwasher and an ice machine. Landlord is providing a 200 amp panel. Can you look at the equipment list and tell me if that is enough?',
  ],
  [
    'shop',
    'Wendy Klomparens',
    'Hair salon. Every time two stylists run dryers at once the breaker pops. Six stations. Need more circuits. Also the sign out front flickers.',
  ],
  [
    'restaurant',
    'Chris Walters',
    'Brewery taproom in Douglas. We are adding a second walk in and a canning line. Need a 100 amp 3 phase feed to the back room. Looking for a number so I can get the business loan paperwork finished with the bank.',
  ],
  [
    'shop',
    'Nancy Dekker',
    'Our credit card processing terminal and the register keep rebooting when the compressor on the ice cream freezer kicks on. Is that a wiring problem? Shop is in Saugatuck, seasonal, we open May 1.',
  ],
  [
    'restaurant',
    'Luis Ortega',
    'Food truck commissary. Need 4 shore power pedestals, 50 amp each. Parking lot in Wyoming. Do you do this kind of work and can you pull the permit?',
  ],
  [
    'shop',
    'Jill Timmerman',
    'I own a quilt shop in Zeeland. Need better lighting over the cutting tables and 4 more outlets along the classroom wall for sewing machines. Also is it possible to put the open sign on a timer.',
  ],
  [
    'shop',
    'Frank DeWitt',
    'Auto repair shop. Need a 60 amp circuit for a new two post lift and a 30 amp for a compressor. Panel is 3 phase 208. Also a quote for LED high bays to replace 12 old metal halides, I heard Consumers has rebates.',
  ],
  [
    'restaurant',
    'Sara Beltman',
    'We are opening a medical weight loss clinic in the plaza on Riley, need a few dedicated outlets for equipment, a data closet circuit and new exam room lighting. Landlord says tenant is responsible for electrical. Is this something you do?',
  ],
  [
    'shop',
    'Pete Vanderhoff',
    'Bar owner in Wayland. We are putting in a sports betting kiosk area and six more TVs. Need outlets up high and a couple of dedicated circuits. Would like it done before football season.',
  ],

  // ---------- F. facility managers / long commercial scopes ----------
  [
    'facility',
    'Robert Achterhof',
    'Facilities manager at a plastics plant in Zeeland. We are a leading manufacturer of injection molded parts for office furniture. We have a new 300 ton press arriving in August and need a 480V 3 phase 200A feed run about 180 ft from the MDP, plus disconnect, plus a 30A 480V circuit for the dryer and a 120V control circuit. Conduit route is overhead on existing strut. Please advise availability for a site walk, we need a formal quote with a not to exceed number for the capital request.',
  ],
  [
    'facility',
    'Denise Kragt',
    'Church facilities committee. Sanctuary lighting is all 500 watt incandescent on old dimmers that buzz. Want to convert to LED, dimmable, about 36 fixtures at 28 ft. We would need a lift. Also the parking lot lights are on a broken timer. Budget is tight so we may phase it.',
  ],
  [
    'facility',
    'Mark Slagh',
    'Maintenance supervisor for a cold storage warehouse in Holland. Need thermal imaging of 6 panels and 2 MCCs for the insurance carrier, and repair of whatever it finds. Also annual testing of emergency lights. Looking for somebody who can do this yearly.',
  ],
  [
    'facility',
    'Tracy Hop',
    'School business office. We need quotes for adding 12 dedicated 20A circuits for charging carts in classrooms across two buildings, work to be done over spring break. Prevailing wage applies. Please send your W9, proof of insurance and license number with the quote. We are required to get three bids.',
  ],
  [
    'facility',
    'Vince Koster',
    'Plant engineer. Scope: (1) relocate two 480V welders, (2) add 6 drops of 120V to a new assembly cell from an existing busway, (3) install 20 LED high bays on existing circuits, (4) add e-stop circuit to conveyor per the drawing. Shutdown is the week of July 4. We are a team of three in maintenance and cannot get to it ourselves. Need a quote by June 1, T&M with a cap is acceptable.',
  ],
  [
    'facility',
    'Gloria Mendez',
    'I manage a senior living community in Grand Haven, 80 apartments. Our generator transfer switch failed its monthly test. The generator company says the ATS is fine and it is a wiring issue on the building side. Need troubleshooting quickly, this is a life safety system.',
  ],
  [
    'facility',
    'Bill Geerlings',
    'Marina in Saugatuck. Dock pedestals on B dock are tripping, and we need ground fault testing for the whole marina per the new code before boats go in. 40 pedestals. Would you be interested in looking at it? We have had years of experience with electricians who do not understand marinas, so tell me honestly if this is not your thing.',
  ],
  [
    'facility',
    'Kathy Doornbos',
    'Office manager at an insurance agency in Byron Center. We are rearranging the office into cubicles and need power poles or floor boxes for 14 workstations, plus moving 3 data drops. Also the breaker room is not ADA compliant according to our landlord, something about clearance in front of the panel? Not sure if that is you or someone else.',
  ],
  [
    'facility',
    'Jeff Rietveld',
    'Farm operation, dairy, 600 head. Need a 400A service upgrade at the parlor, stray voltage investigation (cows are balking at the waterers), and a generator interlock for the well and the bulk tank. Consumers Energy already did their test and says it is on our side.',
  ],
  [
    'facility',
    'Alicia Ford',
    'Daycare center director. Licensing inspector requires tamper resistant outlets in all child areas and GFCI near sinks. 5 rooms, about 45 outlets. We need it done on a weekend. Please include the paperwork the state needs. We are a nonprofit so if you offer any discount that would be appreciated, if you are not interested in a job like this I understand, just let me know either way.',
  ],

  // ---------- G. marketing / software / web companies needing electrical work ----------
  [
    'tech-office',
    'Ryan Steenwyk',
    'We are a digital marketing agency in downtown Holland and we just leased the second floor above the old hardware store. Need 10 more outlets, two dedicated circuits for a server closet and new lighting in the conference room. When could you come look?',
  ],
  [
    'tech-office',
    'Olivia Baker',
    'I am a web developer working from home in Jenison. I need a dedicated 20 amp circuit for my office, the space heater and computers keep tripping the breaker. Also interested in a whole home surge protector.',
  ],
  [
    'tech-office',
    'Nick Veldheer',
    'We are a software company with about 25 people in Grand Rapids. We are building out a small server room and need two 30A 208V circuits, a dedicated mini split circuit, and a UPS bypass. Can you quote from a drawing?',
  ],
  [
    'tech-office',
    'Hannah Kleinheksel',
    'Our web design company is moving into a new office in Zeeland. Need floor outlets for 8 desks, ethernet drops if you do low voltage, and pendant lights over the collaboration table. Landlord approved the changes.',
  ],
  [
    'tech-office',
    'Jake Postmus',
    'I run an SEO company out of my garage (converted to an office). Need it wired properly: subpanel, 8 outlets, LED lights, a mini split, and an exterior light. It currently runs off an extension cord from the house which I know is bad.',
  ],
  [
    'tech-office',
    'Lauren DeBoer',
    'Small app development shop, 6 people, Eastown. The landlord says our suite shares a circuit with the bakery downstairs and it trips every morning when their ovens start. Can you separate it or add a circuit for us?',
  ],
  [
    'tech-office',
    'Aaron Mast',
    "I'm a freelance web designer and video editor. Building a studio in my basement. Need quiet dimmable lighting, isolated ground outlets for audio gear, and a dedicated circuit for the editing workstation. Ballpark?",
  ],
  [
    'tech-office',
    'Michelle Arens',
    'Our company does social media management for restaurants. We bought a small office condo in Hudsonville and the inspection found a Federal Pacific panel. Need it replaced before we move in next month.',
  ],
  [
    'tech-office',
    'Brad Vanderzwaag',
    'We are a web hosting and IT services company. Need a 60A subpanel in our rack room with four L6-30 receptacles and a generator inlet. Three phase is available in the building. Looking for a quote and timeline.',
  ],
  [
    'tech-office',
    'Erin Schaap',
    'I work remotely as a full stack developer and my home office is in a detached garage. Looking to get a 60 amp feeder out there, heat, and decent lighting. About 75 ft from the house panel.',
  ],
  [
    'tech-office',
    'Trevor Haveman',
    'Print and graphic design shop on Chicago Drive. New wide format printer needs a 240V 30A circuit and the laminator needs its own 20A. Also the logo design on our lit sign has a section burned out, do you service sign lighting?',
  ],
  [
    'tech-office',
    'Sophie Laarman',
    'We are a marketing agency with an office on Monroe Center. Two issues: outlets along the north wall are dead, and we want to add under-desk power for 12 sit/stand desks. Building management requires a certificate of insurance before any contractor works in the suite.',
  ],
  [
    'tech-office',
    'Caleb Bruins',
    'Call center / telemarketing office, 40 seats, moving to a new suite in Kentwood. Need power to cubicle whips (8 wire furniture feeds), server closet circuits, and exit lights relocated. Need this priced by the 15th.',
  ],
  [
    'tech-office',
    'Isabel Moreno',
    'I am a virtual assistant and bookkeeper working out of a she-shed in my back yard in Allendale. I would like real power run to it instead of the extension cord. Maybe 30 amps? It is about 50 feet from the house.',
  ],

  // ---------- H. how they found the business ----------
  [
    'found-us',
    'Walt Bareman',
    'Found you on Google, you were right at the top of Google when I searched electrician near Hamilton. Need a quote on a 200 amp upgrade.',
  ],
  [
    'found-us',
    'Cindy Prins',
    'I came across your website while looking for someone to install a generator. I saw you have a lot of 5 star reviews. Would you be interested in looking at our house in Dorr? We have a 2,400 sq ft ranch with a well.',
  ],
  [
    'found-us',
    'Adam Feenstra',
    'Saw your ad on Facebook. Need an EV charger installed for a Chevy Bolt. Panel is on the opposite side of the house from the garage unfortunately.',
  ],
  [
    'found-us',
    'Julie Nykamp',
    'Your reviews on Google are great, that is why I am reaching out. Our panel is buzzing. It is a Square D, maybe 25 years old. Can you come out this week?',
  ],
  [
    'found-us',
    'Darren Weaver',
    'My neighbor on 136th recommended you, you did their panel last fall. I need about the same thing. 100 to 200 amp, overhead service.',
  ],
  [
    'found-us',
    'Lisa Gebben',
    'I visited your website and read the page about panel upgrades, very helpful. You were on the first page of Google for Holland electricians. We have a 100 amp panel and want to add an induction range and a heat pump. Do we need 200 amps?',
  ],
  [
    'found-us',
    'Ken Vos',
    'Clicked your Google ad for panel upgrades. I filled out the short form yesterday but have not heard back so trying this one too. Please call, 616 area code, anytime after 3.',
  ],
  [
    'found-us',
    'Rosa Castillo',
    'Saw your truck in my neighborhood and looked up your website. I need two ceiling fans hung and a bathroom fan replaced. Do you do small jobs like that?',
  ],
  [
    'found-us',
    'Glenn Ter Haar',
    'Nextdoor recommendation. I saw on your website you have 15 years of experience as a master electrician, which is what I want for this. I have a house with a mix of cloth wiring and romex and I want an honest assessment. No obligation on your part to take the job, I just want a straight answer.',
  ],
  [
    'found-us',
    'Tammy Boeskool',
    'I noticed your website says you serve Allegan. I am out by Lake Allegan. Power to my dock and boat lift quit working. Looking for someone who knows the code for docks.',
  ],
  [
    'found-us',
    'Vern Kleis',
    'Got your name from the Holland BPW rebate page I think, or maybe Google. Want the $1000 panel rebate. What do I need to do first?',
  ],
  [
    'found-us',
    'Monica Stoel',
    'Found you through Google reviews. Do you offer free estimates? We need an outlet added for a chest freezer in the garage and an outside outlet for Christmas lights.',
  ],

  // ---------- I. product links ----------
  [
    'links',
    'Aaron Compagner',
    'Would like this charger installed in my garage: https://www.tesla.com/shop/products/wall-connector  Panel is in the basement on the same wall as the garage. Model Y arrives in 3 weeks.',
  ],
  [
    'links',
    'Kim Scholten',
    'Can you install these three pendants over our island? https://www.homedepot.com/p/315987421 and two of these sconces https://www.lowes.com/pd/5013402775 and this fan https://www.amazon.com/dp/B08L5M9BTJ in the living room. Boxes are already there for the pendants I think.',
  ],
  [
    'links',
    'Jon Walcott',
    'Bought this ChargePoint Home Flex https://www.amazon.com/dp/B07WXZDHGV — need a 60 amp circuit run to the garage. 200 amp panel with open spaces.',
  ],
  [
    'links',
    'Abby Kortman',
    'Here is the hot tub we ordered, electrical requirements are on page 4 of the manual: https://www.bullfrogspas.com/wp-content/uploads/owners-manual.pdf  It needs 50A 240V. Delivery in July.',
  ],
  [
    'links',
    'Zach Miedema',
    'I want this generator inlet and interlock kit installed, already bought both: https://a.co/d/4Tz8kQp and https://www.interlockkit.com/intro2.htm  Square D QO panel.',
  ],
  [
    'links',
    'Dana Holleman',
    'Is this chandelier too heavy for a regular ceiling box? 62 lbs. https://www.wayfair.com/lighting/pdp/crystal-chandelier-w004958213.html  Foyer ceiling is about 17 ft.',
  ],
  [
    'links',
    'Phil Wesseldyk',
    'Video of what my panel is doing (buzzing and a breaker that is hot to the touch): https://youtu.be/dQw4w9WgXcQ  Please tell me if I should shut the main off.',
  ],
  [
    'links',
    'Cheryl Bakker',
    'Listing for the house we are buying, the panel photo is picture 31: https://www.zillow.com/homedetails/123-Main-St-Zeeland-MI-49464/12345678_zpid/  Inspector says it is a Zinsco. Rough cost to replace?',
  ],
  [
    'links',
    'Ian Dozeman',
    'Photos of the job are in this album https://photos.app.goo.gl/8Zk3xYp2Qw9LmN7a6 and the fixture I want is https://www.menards.com/main/p-1444452339.htm  Need it mounted on a sloped ceiling.',
  ],
  [
    'links',
    'Gretchen Lamar',
    'We want an Emporia charger, this one: www.emporiaenergy.com/ev-charger and my husband wants to know if you can also do the load management thing so we do not need a panel upgrade.',
  ],
  [
    'links',
    'Oscar Villanueva',
    'Here are the 4 lights we picked out for the kitchen remodel: https://www.lampsplus.com/p/1  https://www.lampsplus.com/p/2  https://www.lampsplus.com/p/3  https://www.lampsplus.com/p/4  Could you tell me what install would cost for all four?',
  ],
  [
    'links',
    'Marilyn Sneller',
    'I shortened the link to the fan because it was really long: https://bit.ly/3xFanLink  It is a 72 inch fan for our great room, 14 foot ceiling.',
  ],

  // ---------- J. Spanish ----------
  [
    'spanish',
    'José Martínez',
    'Hola, necesito un electricista para cambiar el panel de mi casa en Holland. Es de 100 amperios y quiero uno de 200. ¿Cuánto cuesta y cuándo pueden venir?',
  ],
  [
    'spanish',
    'María Guadalupe Sánchez',
    'Buenas tardes. Se fue la luz en la mitad de la casa y los breakers no están botados. Tengo niños pequeños. ¿Pueden venir hoy? Hablo poco inglés.',
  ],
  [
    'spanish',
    'Juan Peña',
    'Necesito instalar un cargador para carro eléctrico en mi garage. Deseo un presupuesto gratis si es posible. Vivo en Wyoming, Michigan.',
  ],
  [
    'spanish',
    'Ana Lucía Gómez',
    'Tengo un restaurante en Grand Rapids y el refrigerador grande bota el breaker cada noche. Necesito ayuda urgente por favor. Mi número es el mejor contacto.',
  ],
  [
    'spanish',
    'Roberto Núñez',
    'Compré una casa vieja y el inspector dice que el cableado es de aluminio. ¿Ustedes hacen ese trabajo? Gracias.',
  ],
  [
    'spanish',
    'Carmen Ruiz',
    'Quiero poner luces en el patio y dos enchufes afuera. También un ventilador de techo en la sala. ¿Me pueden dar un estimado?',
  ],
  [
    'spanish',
    'Miguel Ángel Torres',
    'Soy dueño de un taller mecánico en Holland. Necesito un circuito de 220 para un compresor nuevo y más luces LED. Vi su página en Google y tiene buenas reseñas.',
  ],
  [
    'spanish',
    'Esperanza Flores',
    'Mi estufa eléctrica no prende y el enchufe se ve quemado. Rento la casa pero el dueño me dijo que llamara a un electricista con licencia. ¿Cuánto cobran por venir a revisar?',
  ],
  [
    'spanish',
    'Pedro Aguilar',
    'Hola, hablo español e inglés. I need a subpanel in my garage for my welding. Necesito 50 amperios para la soldadora. Call me in English or Spanish, either is fine.',
  ],
  [
    'spanish',
    'Lupita Domínguez',
    'Necesito el servicio de aseo... perdón, de electricidad jaja. El baño no tiene luz y el abanico no sirve. Vivo en Fennville.',
  ],

  // ---------- K. terse one-liners ----------
  ['terse', 'Bob Smith', 'panel upgrade quote'],
  ['terse', 'Ed Kuipers', 'Need EV charger installed.'],
  ['terse', 'Sherry Lems', 'outlet not working'],
  ['terse', 'Don Zeerip', 'call me'],
  ['terse', 'T. Boerman', 'generator'],
  ['terse', 'Al Brink', 'how much for 200 amp service?'],
  ['terse', 'Jo Hop', 'Breaker keeps tripping. Help.'],
  ['terse', 'Vicki Roon', 'Do you do knob & tube?'],
  ['terse', 'Stan Kole', 'no power to garage'],
  ['terse', 'Barb Essink', 'Hot tub hookup, Hamilton, asap'],
  ['terse', 'Les Schippers', 'lights flickering!!!'],
  ['terse', 'Marv Poll', 'pls call re: service mast'],

  // ---------- L. competitor quotes / financing / credit cards / free estimates ----------
  [
    'pricing',
    'Craig Hassevoort',
    'I have a quote from another company for $4,800 to go from 100 to 200 amps. That seems high. Could you give me a second opinion? Same scope: new panel, new meter socket, new mast, grounding.',
  ],
  [
    'pricing',
    'Theresa Maat',
    'Do you offer financing? We need a panel replacement and a partial rewire but cannot pay it all at once. Also do you take credit cards?',
  ],
  [
    'pricing',
    'Wes Jipping',
    'Is the estimate free? Another electrician wanted $150 just to come look. I need three circuits added in a basement.',
  ],
  [
    'pricing',
    'Joan Vander Zwaag',
    'Mister Sparky quoted me $9,200 for a panel and whole house surge protection. Your website says clear pricing so I would like to compare. No pressure, I am getting three quotes.',
  ],
  [
    'pricing',
    'Rob Hoezee',
    'Can I pay with a credit card or do you only take checks? And is there a discount for cash? Job is a 50 amp RV outlet by the driveway.',
  ],
  [
    'pricing',
    'Deanna Kooistra',
    'We are on a tight budget. What is the most affordable price you could do for swapping 8 light fixtures we already bought? All are simple swaps, same locations.',
  ],
  [
    'pricing',
    'Harold Brummel',
    'I am a senior and a veteran. Do you have any discounts? I need my fuse box replaced, the insurance company is going to drop me. Is there any no obligation estimate so I can see whether I can afford it?',
  ],
  [
    'pricing',
    'Amber Van Wieren',
    'Looking for 0% financing or a payment plan for a generator install, the Generac dealer offered Synchrony financing but their install price was crazy. Do you install customer supplied generators?',
  ],
  [
    'pricing',
    'Russ Dannenberg',
    'Another electrician told me I need a whole new service for $7k. A different one said just a new panel for $2,500. I do not know who to believe. Would you come give an honest opinion? Happy to pay for your time.',
  ],
  [
    'pricing',
    'Colleen Smit',
    'Does Consumers Energy or Holland BPW have rebates for panel upgrades or EV chargers? And can you help with the paperwork? Trying to figure out our total cost before we commit.',
  ],
  [
    'pricing',
    'Duane Vis',
    'What is your hourly rate and is there a minimum? I only need one outlet moved about 3 feet. If you are not interested in something that small, no hard feelings.',
  ],
  [
    'pricing',
    'Peggy Langeland',
    'My home warranty company will only pay $500 toward a panel replacement and says I have to use their contractor, who cannot come for three weeks. Could I pay you with a credit card and get reimbursed? Need an itemized invoice.',
  ],

  // ---------- M. websites / apps / smart home ----------
  [
    'smart-home',
    'Evan Driesenga',
    'Need a Tesla Wall Connector installed and set up in the Tesla app, including the power sharing with a second unit later. 48 amp if my panel can handle it.',
  ],
  [
    'smart-home',
    'Natalie Hoving',
    'Want to convert most of the house to Lutron Caseta smart switches and dimmers, about 22 switches. Several are 3-ways. Some boxes do not have neutrals I think. Do you do smart home automation installs?',
  ],
  [
    'smart-home',
    'Ross Lampen',
    'ChargePoint app says "ground fault detected" and the charger will not start. It worked for a year. Charger is a Home Flex on a 50 amp breaker. Can you diagnose?',
  ],
  [
    'smart-home',
    'Vanessa Kiel',
    'Interested in a Span smart panel or the Leviton smart breakers so I can see usage in an app. Also want a Sense energy monitor if the Span is too pricey. What do you recommend?',
  ],
  [
    'smart-home',
    'Carter Ebels',
    'Ring floodlight cam and Ring doorbell install. No existing wiring at the garage peak for the floodlight. Also want outlets in the soffit for permanent holiday lights that run from an app.',
  ],
  [
    'smart-home',
    'Holly Geurink',
    'Our Nest thermostat says no power to the R wire, HVAC guy says it is an electrical issue with the furnace circuit. Also looking to add Alexa controlled shades in the great room which need outlets up high.',
  ],
  [
    'smart-home',
    'Shane Brandsen',
    'I am putting in a Home Assistant setup with Zigbee switches and want to add neutral wires to about 10 switch boxes, plus a dedicated circuit for a small network rack in the basement. I use AI automation for the lights, so the switches need to be always powered.',
  ],
  [
    'smart-home',
    'Becky Zoerhof',
    'The website for our utility says we can opt out of the smart meter but then we need a meter socket change? Consumers sent a letter. Can you tell me what is actually required on our side?',
  ],
  [
    'smart-home',
    'Garrett Wiersma',
    'Looking for a Generac with the Mobile Link app and a smart transfer switch with load shedding for the AC and range. 3,000 sq ft, natural gas, 200 amp service.',
  ],
  [
    'smart-home',
    'Paige Mokma',
    'Ford Charge Station Pro for an F-150 Lightning with the home backup feature (Sunrun integration). 80 amp charger. I am pretty sure I need a service upgrade. Who handles the Ford app commissioning, you or Sunrun?',
  ],

  // ---------- N. crypto-mining / casino / gaming / grow rooms ----------
  [
    'specialty',
    'Dylan Prince',
    'I want to set up 6 ASIC miners in my pole barn for crypto mining. Each one pulls about 3,400 watts at 240V. Need a subpanel and six 240V 20 amp outlets, plus ventilation fan circuits. What size service do I need?',
  ],
  [
    'specialty',
    'Tasha Williams',
    'We are a licensed grow operation in Allegan County (LARA licensed). Need 400A 3 phase service for a new flower room, lighting controllers, dehumidifiers and HVAC. Can you do commercial grow room buildouts?',
  ],
  [
    'specialty',
    'Curt Vander Meulen',
    'Home gaming room in the basement. Need a dedicated circuit for two gaming PCs, another for a golf simulator and projector, LED strip lighting in the soffit, and floor outlets. The room is framed but not drywalled.',
  ],
  [
    'specialty',
    'Renee Shagonaby',
    'Facilities department at the casino in Wayland. Looking for a local contractor for small projects on the gaming floor support areas, back of house lighting retrofits and receptacle additions for new slot bank layouts. Is this something you would bid on? There is a vendor licensing process through the tribe.',
  ],
  [
    'specialty',
    'Marcus Lee',
    'Personal grow tent in my basement (legal, 12 plants). I need a dedicated 20A circuit and a GFCI outlet near the tent, the lights and the dehumidifier are tripping the breaker shared with the freezer.',
  ],
  [
    'specialty',
    'Brett Sytsma',
    'Bitcoin mining container going on my farm property. 200kW. Consumers is setting a transformer. I need an electrician for the secondary side: service entrance, 800A switchboard, feeders to the container. Is that in your wheelhouse or too big?',
  ],
  [
    'specialty',
    'Angie Rookus',
    'We run a charity poker room and bingo hall in Grand Rapids. Need new outlets for card tables with USB, better lighting over the tables, and the neon signs moved. Open evenings only so daytime work is perfect.',
  ],
  [
    'specialty',
    'Devin Hekman',
    'Opening an arcade and esports lounge in Holland. 40 gaming stations, each needs about 800W. Plus a snack bar. Need a load calc and a quote. Landlord has 400A 208V 3 phase available.',
  ],
  [
    'specialty',
    'Kelsey Vander Laan',
    'Greenhouse grower, vegetables and bedding plants. Need to add 60 LED grow lights in house 4 and a new 200A panel. Consumers has an ag rebate, do you help with that application?',
  ],
  [
    'specialty',
    'Omar Haddad',
    'Hookah lounge and game room buildout in Kentwood. Need outlets at each seating area, LED accent lighting, a dedicated circuit for the ventilation system and exit/emergency lights per the fire marshal.',
  ],

  // ---------- O. pasted text with angle brackets, signatures, model numbers, [url] ----------
  [
    'pasted',
    'John Schrotenboer',
    'Need a breaker replaced. The label says model <QO120> and it will not reset. Panel is Square D.',
  ],
  [
    'pasted',
    'Linda Hofman',
    'Please contact my husband as well: Jim Hofman <jim.hofman@example.com>. We need a quote for a generator.',
  ],
  [
    'pasted',
    'Greg Althuis',
    'Forwarding what my tenant sent me:\n\nFrom: Katie R <katier22@example.com>\nSubject: outlets\n\nHi Greg, the outlets in the kitchen quit again and the fridge is off.\n\nCan you get out there today?',
  ],
  [
    'pasted',
    'Sandy Meeuwsen',
    'Can you install this fan? [url]https://www.amazon.com/dp/B07FAN123[/url] Copied the link from a forum post, sorry if it looks weird.',
  ],
  [
    'pasted',
    'Wayne Tuls',
    'Load is <80% of the panel rating according to my math but the inspector wants a real load calc. 100A service -> adding a 40A range and a 30A dryer. Can you do the calculation and sign it?',
  ],
  [
    'pasted',
    'Trish Bol',
    'Hi,\n\nWe need two outlets added in our office.\n\nThanks,\nTrish Bol\nOffice Manager | Lakeshore Dental\n(616) 555-0142 | trish@lakeshoredental.example\n<https://www.lakeshoredental.example>',
  ],
  [
    'pasted',
    'Ray Nagelkirk',
    'Error on the charger display reads <E-03 ground fault> then it resets. JuiceBox 40. Started after the storm.',
  ],
  [
    'pasted',
    'Cathy Vork',
    'I love your reviews <3 Need a ceiling fan installed in a room with a vaulted ceiling. Fan is already purchased.',
  ],
  [
    'pasted',
    'Neil Dozeman',
    'Wire in the attic is marked <AWG 12 CU 2 CDRS WITH AWG 12 GROUND TYPE NM-B 600V> but the breaker is a 30. Is that a problem? Previous owner did a lot of his own work.',
  ],
  [
    'pasted',
    'Fran Riemersma',
    'Address is 4521 <street name hidden until you call> in Zeeland, sorry, I do not like putting my address on web forms. Need a quote to replace a panel.',
  ],

  // ---------- P. miscellaneous natural phrasing ----------
  [
    'misc',
    'Arlene Huyser',
    'I just need one light switch replaced. If you are not interested in a job this small that is fine, could you recommend a handyman?',
  ],
  [
    'misc',
    'Corey Bremer',
    'Please do not add me to any mailing list, I want to opt out of marketing emails, but do call me about a quote for a 60 amp subpanel in my shop.',
  ],
  [
    'misc',
    'Deb Kloosterman',
    'This is not spam lol, your form kicked me out the first time. I need an electrician for a bad outlet in my kitchen that sparked.',
  ],
  [
    'misc',
    'Min-jun Seo',
    'My name is Min-jun Seo. We bought a home in Ada and need the panel inspected before we install an induction cooktop. Thanks, Mr. Seo',
  ],
  [
    'misc',
    'Tim Wolbers',
    'We like to support small businesses like yours rather than the big franchise outfits. Need a quote on rewiring a detached garage.',
  ],
  [
    'misc',
    'Judy Elzinga',
    'It is so hard to find good electricians like you who actually call back. My friend Marge said you did. I need my dryer outlet changed from 3 prong to 4 prong.',
  ],
  [
    'misc',
    'Phil Ypma',
    'Can we schedule a call this week to go over the scope? It is easier to explain by phone. Remodel of a lake cottage: new panel, rewire of the kitchen, baseboard heat circuits.',
  ],
  [
    'misc',
    'Karla Rietman',
    'What do I need to do to stop receiving shocks from my metal porch railing? It tingles when it rains. There is a light mounted on it.',
  ],
  [
    'misc',
    'Elliot Banks',
    'Our nonprofit is putting out a press release about our new community center opening on May 3 and the lights in the gym are not done. Need 16 high bays installed fast. Donated fixtures, we have a lift.',
  ],
  ['misc', 'Sharon Tigelaar', 'ilovemyelectricianbuttheyretired@example.com'],
  [
    'misc',
    'Gabe Wynsma',
    'My domain name for email is wynsmafarms.com so if my reply goes to your junk folder that is why. Need a grain bin dryer circuit, 3 phase converter, about 30 HP.',
  ],
  [
    'misc',
    'Rita Dalman',
    'Mi-young here (Rita is my English name). 전기 패널에서 소리가 납니다. 빨리 와주세요. Panel is making noise, please come soon.',
  ],
];

// SPAM: typical unsolicited pitches a contractor's contact form receives.
export const SPAM = [
  'Hi, we offer SEO services that improve your Google rankings and bring organic traffic.',
  'I built a free mockup. Our web design agency can do a full website redesign for you.',
  'We deliver exclusive leads for electricians with pay per lead pricing. Book a demo today.',
  'Affordable digital marketing for contractors: https://growth.example/offer',
  'Get business funding and working capital approved in 24 hours.',
  "Hello, I'm a freelance web developer and would love to help with your site.",
  'Special offer inside. Reply STOP to unsubscribe from future messages.',
  'Check this out https://bit.ly/3xYz for your business',
  'Grab a time on my calendar: https://calendly.com/someone/15min',
  'See https://a.example https://b.example https://c.example https://d.example and https://e.example',
  'Best online casino with free spins and a casino bonus for new players.',
  'I came across your website. We specialize in growth with a team of experts.',
  'Your site uses copyrighted images. This is a DMCA notice, see the evidence here.',
  'We offer SEO services and link building for contractors.',
  'Hi, I was just browsing your website and noticed it is not showing up on the first page of Google for "electrician Holland MI". We can get you on the first page within 90 days. Would you be interested in a free audit?',
  'Hello, my name is Priya and I am a web designer with 8 years of experience. I can redesign your website at an affordable price. Please reply to this email if you are interested.',
  'We are a team of 20 developers offering web development services, app development and SEO at very affordable packages. Can I send you our portfolio?',
  'Do you need more electrical leads? We provide exclusive leads and booked appointments for electricians in Michigan. No contracts. Schedule a call: https://calendly.com/leadpro/intro',
  'Your business may qualify for up to $250,000 in working capital. Funding in as little as 24 hours, no collateral. Reply YES for details or STOP to opt out.',
  'Hi, I am a virtual assistant from the Philippines. I can handle your admin tasks, data entry and bookkeeping for $5/hr. Would you be interested?',
  'Never miss another call! Our AI receptionist answers 24/7 and books jobs straight to your calendar. Book a demo today.',
  'NOTICE: Your domain name toptier-electrical.com is due for renewal. Failure to complete your domain renewal may result in cancellation. Pay here: http://domain-notices.example/pay',
  'Hello. I am a professional photographer and I found my copyrighted images on your website. This is copyright infringement. See proof: https://drive.example/file and remove them or I will take legal action.',
  'We can get you 50 more 5-star reviews on Google this month and remove negative reviews. Guaranteed results or your money back.',
  'Hey, I noticed your website is not mobile friendly and your page speed is poor. I made a free mockup of your new homepage. Want to see it?',
  'We are a leading manufacturer of LED lighting and electrical fittings in Shenzhen. Factory price, OEM/ODM accepted. Can I send you our catalog?',
  'I can send your message to millions of contact forms just like I sent this one to you. Contact form marketing works. Prices at https://formblaster.example',
  'Earn money online with our crypto investment platform. Passive income of 3% daily. Join now https://t.me/cryptogains',
  'Hi, we provide commercial cleaning services and janitorial services in your area. Can we send you a no obligation quote?',
  'Are you the decision maker for marketing? We help home service businesses like yours get more customers with Google Ads. Would you be interested in a quick 15 minute call?',
  'I want to buy your business. We are investors looking to acquire electrical contractors in Michigan. Is the owner open to selling? Free business valuation.',
  'Your website has accessibility issues and is not ADA compliant. You could be sued. We fix WCAG problems fast. Reply for a free website audit.',
  'Hello, we offer outsourcing: a dedicated offshore team for estimating, drafting and bookkeeping services. White label, affordable price.',
  'Lose weight fast with this weight loss supplement doctors hate! Order now https://slimfast.example/buy',
  'Bet on your favorite team! Sports betting bonus and free spins at https://betking.example',
  'Hi, I am an SEO expert. If you are not interested, please ignore this message. Otherwise I can share our packages and guaranteed results.',
  'Hello team, we would like to publish a guest post on your blog with one dofollow link. How much do you charge for a sponsored post?',
  'Missed call text back + chatbot for contractors. We help you grow your business on autopilot. Free demo.',
  'Hi there, I noticed your Google Business Profile is not fully optimized. We specialize in local SEO for electricians. Can I send you a proposal?',
  'We are a digital marketing agency and we would love to help you get more leads. Our services include SEO, PPC and social media marketing.',
  "I'm a web developer and I noticed some errors on your website that are hurting your rankings. I can fix them for a small fee.",
];
