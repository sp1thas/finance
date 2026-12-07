/**
 * Seeded COICOP 2018 tree.
 *
 * Under Expenses the first three levels are fixed: division, group, class.
 * Names keep the spelling the household already used in its ledger so history
 * stays readable. Leaves are optional and are the only nodes a user may add.
 */
export type SeedNode = {
  name: string;
  code?: string;
  children?: SeedNode[];
};

const food: SeedNode = {
  name: "Food",
  code: "01",
  children: [
    {
      name: "Food",
      code: "01.1",
      children: [
        { name: "Cereals", code: "01.1.1", children: [{ name: "Bread-and-bakery" }] },
        { name: "Meat", code: "01.1.2", children: [{ name: "Fresh-meat" }] },
        { name: "Fish", code: "01.1.3" },
        { name: "Milk-cheese-eggs", code: "01.1.4" },
        { name: "Oils-and-fats", code: "01.1.5" },
        { name: "Fruit", code: "01.1.6" },
        { name: "Vegetables", code: "01.1.7" },
        {
          name: "Sugar-confectionery",
          code: "01.1.8",
          children: [{ name: "Patisserie" }],
        },
        {
          name: "Ready-made-food",
          code: "01.1.9",
          children: [{ name: "Supermarket" }, { name: "Delicatessen" }],
        },
        { name: "Other-food" },
      ],
    },
    {
      name: "Non-alcoholic-beverages",
      code: "01.2",
      children: [
        { name: "Coffee", code: "01.2.1", children: [{ name: "Coffee-capsules" }] },
        { name: "Mineral-waters", code: "01.2.2" },
        { name: "Other-beverages", code: "01.2.9" },
      ],
    },
  ],
};

const alcoholTobacco: SeedNode = {
  name: "Alcohol-tobacco",
  code: "02",
  children: [
    {
      name: "Alcoholic-beverages",
      code: "02.1",
      children: [
        { name: "Spirits", code: "02.1.1" },
        { name: "Wine", code: "02.1.2" },
        { name: "Beer", code: "02.1.3" },
      ],
    },
    { name: "Tobacco", code: "02.2", children: [{ name: "Tobacco", code: "02.2.0" }] },
  ],
};

const clothing: SeedNode = {
  name: "Clothing",
  code: "03",
  children: [
    {
      name: "Clothing",
      code: "03.1",
      children: [
        { name: "Garments", code: "03.1.2" },
        { name: "Footwear", code: "03.1.3" },
        { name: "Clothing-materials", code: "03.1.1" },
      ],
    },
    {
      name: "Footwear",
      code: "03.2",
      children: [{ name: "Shoes", code: "03.2.1" }],
    },
  ],
};

const housing: SeedNode = {
  name: "Housing",
  code: "04",
  children: [
    {
      name: "Actual-rentals",
      code: "04.1",
      children: [{ name: "Main-residence", code: "04.1.1" }],
    },
    { name: "Imputed-rentals", code: "04.2", children: [{ name: "Main-residence", code: "04.2.1" }] },
    {
      name: "Maintenance-repairs",
      code: "04.3",
      children: [
        { name: "Materials", code: "04.3.1" },
        { name: "Services", code: "04.3.2" },
      ],
    },
    { name: "Water-supply", code: "04.4", children: [{ name: "Water-supply", code: "04.4.1" }] },
    {
      name: "Electricity-gas-fuels",
      code: "04.5",
      children: [
        { name: "Electricity", code: "04.5.1" },
        { name: "Gas", code: "04.5.2" },
        { name: "Liquid-fuels", code: "04.5.3" },
      ],
    },
  ],
};

const furnishings: SeedNode = {
  name: "Furnishings",
  code: "05",
  children: [
    {
      name: "Furniture",
      code: "05.1",
      children: [{ name: "Household-furniture", code: "05.1.1" }],
    },
    { name: "Carpets", code: "05.2" },
    { name: "Household-textiles", code: "05.3" },
    { name: "Major-household-appliances", code: "05.4" },
    { name: "Small-electric-household-appliances", code: "05.5" },
    {
      name: "Tableware",
      code: "05.6",
      children: [{ name: "Ceramic-ware", children: [{ name: "Gift" }] }],
    },
    {
      name: "Tools",
      code: "05.7",
      children: [{ name: "Non-motorized-tools", children: [{ name: "BBQ" }] }],
    },
    {
      name: "Goods-services-household-maintenance",
      code: "05.8",
      children: [
        {
          name: "Domestic-services",
          code: "05.8.1",
          children: [{ name: "House-cleaning" }],
        },
      ],
    },
  ],
};

const health: SeedNode = {
  name: "Health",
  code: "06",
  children: [
    {
      name: "Medicines-and-health-products",
      code: "06.1",
      children: [
        { name: "Medicines", code: "06.1.1" },
        { name: "Other-medical-products", code: "06.1.3" },
      ],
    },
    {
      name: "Outpatient-care",
      code: "06.2",
      children: [
        { name: "Medical-services", code: "06.2.1" },
        { name: "Dental-services", code: "06.2.2" },
        { name: "Other-outpatient", children: [{ name: "Pediatrician" }] },
      ],
    },
    {
      name: "Inpatient-care",
      code: "06.3",
      children: [{ name: "Inpatient-curative", children: [{ name: "Hospital" }] }],
    },
  ],
};

const transport: SeedNode = {
  name: "Transport",
  code: "07",
  children: [
    {
      name: "Purchase-vehicles",
      code: "07.1",
      children: [
        { name: "Motor-cars", code: "07.1.1" },
        { name: "Motorcycles", code: "07.1.3" },
      ],
    },
    {
      name: "Personal-transport-operation",
      code: "07.2",
      children: [
        { name: "Parts", code: "07.2.1", children: [{ name: "Accessories" }] },
        { name: "Fuels", code: "07.2.2" },
        { name: "Maintenance", code: "07.2.3" },
        { name: "Other-services", code: "07.2.4", children: [{ name: "Tolls" }] },
      ],
    },
    {
      name: "Passenger-transport",
      code: "07.3",
      children: [
        { name: "Rail", code: "07.3.1" },
        { name: "Road", code: "07.3.2", children: [{ name: "Bus" }] },
        { name: "Air", code: "07.3.3" },
        { name: "Sea", code: "07.3.4" },
        { name: "Combined", code: "07.3.5" },
      ],
    },
    {
      name: "Goods-transport",
      code: "07.4",
      children: [{ name: "Courier", children: [{ name: "Parcel" }] }],
    },
  ],
};

const communication: SeedNode = {
  name: "Communication",
  code: "08",
  children: [
    { name: "Postal-services", code: "08.1" },
    { name: "Telephone-equipment", code: "08.2" },
    {
      name: "Communication-services",
      code: "08.3",
      children: [
        { name: "Internet", children: [{ name: "Hosting" }] },
        { name: "Mobile", code: "08.3.2" },
        { name: "Landline", code: "08.3.1" },
      ],
    },
  ],
};

const recreation: SeedNode = {
  name: "Recreation",
  code: "09",
  children: [
    {
      name: "Recreational-goods",
      code: "09.1",
      children: [{ name: "Games-toys", code: "09.1.3" }],
    },
    {
      name: "Other-recreational-goods",
      code: "09.3",
      children: [
        { name: "Games-toys" },
        { name: "Sporting-equipment", children: [{ name: "Hiking" }] },
      ],
    },
    {
      name: "Recreational-services",
      code: "09.4",
      children: [
        { name: "Sporting-services", children: [{ name: "Climbing" }] },
        { name: "Cultural-services", code: "09.4.2" },
      ],
    },
    { name: "Newspapers-books", code: "09.5" },
    { name: "Package-holidays", code: "09.6" },
  ],
};

const education: SeedNode = {
  name: "Education",
  code: "10",
  children: [
    { name: "Education-services", code: "10.1" },
    { name: "Education-goods", code: "10.2" },
  ],
};

const restaurants: SeedNode = {
  name: "Restaurants",
  code: "11",
  children: [
    {
      name: "Food-serving",
      code: "11.1",
      children: [
        {
          name: "Restaurants-cafes",
          code: "11.1.2",
          children: [
            { name: "Restaurant" },
            { name: "Coffee" },
            { name: "Takeaway" },
            { name: "Bar" },
          ],
        },
        { name: "Canteens", code: "11.1.1" },
      ],
    },
    { name: "Accommodation", code: "11.2", children: [{ name: "Accommodation" }] },
  ],
};

const financial: SeedNode = {
  name: "Financial",
  code: "12",
  children: [
    {
      name: "Insurance",
      code: "12.1",
      children: [
        { name: "Life-insurance", code: "12.1.1" },
        { name: "Vehicle-insurance", code: "12.1.3" },
        { name: "Other-insurance", code: "12.1.9" },
      ],
    },
    {
      name: "Financial-services",
      code: "12.2",
      children: [
        {
          name: "Explicit-charges",
          children: [{ name: "Account-fees" }, { name: "Card-fee" }],
        },
        { name: "Loan-interest" },
        { name: "Other-financial-services", code: "12.2.2" },
      ],
    },
  ],
};

const personal: SeedNode = {
  name: "Personal",
  code: "13",
  children: [
    { name: "Hairdressing", code: "13.1.1" },
    {
      name: "Personal-effects",
      code: "13.2",
      children: [
        { name: "Jewellery", code: "13.2.1" },
        { name: "Other-personal-effects", children: [{ name: "Baby-articles" }] },
      ],
    },
    {
      name: "Social-protection",
      code: "13.3",
      children: [
        {
          name: "Childcare",
          code: "13.3.1",
          children: [{ name: "Babysitter" }],
        },
      ],
    },
    {
      name: "Other-services",
      code: "13.9",
      children: [{ name: "Other-services", children: [{ name: "Legal" }] }],
    },
  ],
};

/**
 * Division 00: flows that are neither consumption nor salary. Interest credited
 * and the withholding tax on it, direct taxes, and transfers between people or
 * accounts. Kept out of consumption totals on purpose.
 */
const nonConsumption: SeedNode = {
  name: "Non-Consumption",
  code: "00",
  children: [
    { name: "Interest-Income" },
    { name: "Direct-Taxes" },
    { name: "Transfers" },
  ],
};

const excluded: SeedNode = {
  name: "Excluded",
  children: [
    { name: "Cash" },
    { name: "Donation" },
    { name: "Loan-principal", children: [{ name: "Car-loan" }] },
    { name: "Transfers-to-people", children: [{ name: "Bill-split" }] },
    { name: "Taxes" },
  ],
};

export const TAXONOMY_SEED: SeedNode[] = [
  {
    name: "Income",
    children: [
      {
        name: "Salary",
        children: [{ name: "Net-salary" }],
      },
      {
        name: "Interest",
        children: [{ name: "Interest-tax" }],
      },
      { name: "Refunds" },
      { name: "Other" },
    ],
  },
  {
    name: "Expenses",
    children: [
      nonConsumption,
      food,
      alcoholTobacco,
      clothing,
      housing,
      furnishings,
      health,
      transport,
      communication,
      recreation,
      education,
      restaurants,
      financial,
      personal,
      excluded,
    ],
  },
  {
    name: "Equity",
    children: [
      { name: "Transfers-to-people" },
      { name: "Internal-transfer", children: [{ name: "Card-payment" }, { name: "Account-transfer" }] },
      { name: "Investment" },
      { name: "Unmatched" },
    ],
  },
];

export const UNCATEGORIZED_LABEL = "Uncategorized";
